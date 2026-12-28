/*
 * 169 Password Manager — Windows passkey provider helper (v1.2.59).
 *
 * Windows 11 lists third-party passkey managers in Settings > Accounts > Passkeys > Advanced options.
 * It talks to them through the COM interface IPluginAuthenticator (microsoft/webauthn, MIT).
 * This small exe is that COM server. It holds NO keys: every request is passed, unchanged and with
 * Windows' own signature, to the running 169 app over a per-user named pipe. The app checks the
 * Windows signature, keeps the passkey private keys encrypted in the vault and does the signing.
 *
 * Commands (run by the app, from the package folder so they share the package identity):
 *   pm169-passkey.exe register     add or refresh 169 in the Windows passkey manager list
 *   pm169-passkey.exe state        {"registered":..,"enabled":..}
 *   pm169-passkey.exe unregister
 *   pm169-passkey.exe opkey        base64 BCRYPT public key Windows signs requests with
 *   pm169-passkey.exe uvkey        base64 BCRYPT public key of the Windows Hello check
 *   pm169-passkey.exe creds        stdin: one passkey per line, 6 base64 fields separated by TAB
 *                                  (credentialId, rpId, rpName, userId, userName, displayName) — what
 *                                  Windows shows in its passkey list. No secrets.
 *   pm169-passkey.exe -PluginActivated   started by COM (AppxManifest comServer)
 *
 * Build: node scripts/build-passkey-helper.mjs (zig cc, x86_64 + aarch64).
 */
#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <wincrypt.h>
#include <shellapi.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

#include "webauthn.h"
#include "webauthnplugin.h"
#include "pluginauthenticator.h"
#include "logo_svg.h" /* generated: PM169_LOGO_SVG_B64 (L"...") */

/* {07aed92d-7ba7-481f-b795-5cae0e07cb9a} — must match the AppxManifest com:Class Id. */
static const CLSID CLSID_PM169Passkey = {0x07aed92d, 0x7ba7, 0x481f, {0xb7, 0x95, 0x5c, 0xae, 0x0e, 0x07, 0xcb, 0x9a}};
/* IPluginAuthenticator: d26bcf6f-b54c-43ff-9f06-d5bf148625f7 */
static const IID IID_PM169PluginAuthenticator = {0xd26bcf6f, 0xb54c, 0x43ff, {0x9f, 0x06, 0xd5, 0xbf, 0x14, 0x86, 0x25, 0xf7}};

/* AAGUID f6b5cb38-bc52-4c91-951d-562d561f3017 (big endian, as in authenticator data). */
#define PM169_AAGUID 0xf6, 0xb5, 0xcb, 0x38, 0xbc, 0x52, 0x4c, 0x91, 0x95, 0x1d, 0x56, 0x2d, 0x56, 0x1f, 0x30, 0x17

/* CTAP2 authenticatorGetInfo:
 * {1:["FIDO_2_0","FIDO_2_1"], 3:h'AAGUID', 4:{"rk":true,"up":true,"uv":true}, 9:["internal"], 10:[{"alg":-7,"type":"public-key"}]} */
static const BYTE kAuthenticatorInfo[] = {
  0xA5,
  0x01, 0x82, 0x68, 'F','I','D','O','_','2','_','0', 0x68, 'F','I','D','O','_','2','_','1',
  0x03, 0x50, PM169_AAGUID,
  0x04, 0xA3, 0x62, 'r','k', 0xF5, 0x62, 'u','p', 0xF5, 0x62, 'u','v', 0xF5,
  0x09, 0x81, 0x68, 'i','n','t','e','r','n','a','l',
  0x0A, 0x81, 0xA2, 0x63, 'a','l','g', 0x26, 0x64, 't','y','p','e', 0x6A, 'p','u','b','l','i','c','-','k','e','y'
};

#define PM169_NAME L"169 Password Manager"
/* Plugin RP ID: required by WebAuthNPluginAddAuthenticator (NTE_INVALID_PARAMETER without it). */
#define PM169_RPID L"pm.example.com"
#ifndef NTE_USER_CANCELLED
#define NTE_USER_CANCELLED ((HRESULT)0x80090036L)
#endif

/* ---------------------------------------------------------------- webauthn.dll (loaded at run time) */
static HMODULE g_webauthn;
#define WA_FN(name) static __typeof__(name) *p##name
WA_FN(WebAuthNPluginAddAuthenticator);
WA_FN(WebAuthNPluginFreeAddAuthenticatorResponse);
WA_FN(WebAuthNPluginRemoveAuthenticator);
WA_FN(WebAuthNPluginUpdateAuthenticatorDetails);
WA_FN(WebAuthNPluginGetAuthenticatorState);
WA_FN(WebAuthNPluginAuthenticatorAddCredentials);
WA_FN(WebAuthNPluginAuthenticatorRemoveAllCredentials);
WA_FN(WebAuthNPluginPerformUserVerification);
WA_FN(WebAuthNPluginFreeUserVerificationResponse);
WA_FN(WebAuthNPluginGetUserVerificationPublicKey);
WA_FN(WebAuthNPluginGetOperationSigningPublicKey);
WA_FN(WebAuthNPluginFreePublicKeyResponse);
WA_FN(WebAuthNEncodeMakeCredentialResponse);
WA_FN(WebAuthNEncodeGetAssertionResponse);

static BOOL load_webauthn(void) {
  if (g_webauthn) return TRUE;
  g_webauthn = LoadLibraryExW(L"webauthn.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
  if (!g_webauthn) return FALSE;
#define WA_LOAD(name) p##name = (__typeof__(name) *)(void *)GetProcAddress(g_webauthn, #name)
  WA_LOAD(WebAuthNPluginAddAuthenticator);
  WA_LOAD(WebAuthNPluginFreeAddAuthenticatorResponse);
  WA_LOAD(WebAuthNPluginRemoveAuthenticator);
  WA_LOAD(WebAuthNPluginUpdateAuthenticatorDetails);
  WA_LOAD(WebAuthNPluginGetAuthenticatorState);
  WA_LOAD(WebAuthNPluginAuthenticatorAddCredentials);
  WA_LOAD(WebAuthNPluginAuthenticatorRemoveAllCredentials);
  WA_LOAD(WebAuthNPluginPerformUserVerification);
  WA_LOAD(WebAuthNPluginFreeUserVerificationResponse);
  WA_LOAD(WebAuthNPluginGetUserVerificationPublicKey);
  WA_LOAD(WebAuthNPluginGetOperationSigningPublicKey);
  WA_LOAD(WebAuthNPluginFreePublicKeyResponse);
  WA_LOAD(WebAuthNEncodeMakeCredentialResponse);
  WA_LOAD(WebAuthNEncodeGetAssertionResponse);
  return pWebAuthNPluginAddAuthenticator && pWebAuthNPluginGetAuthenticatorState &&
         pWebAuthNEncodeMakeCredentialResponse && pWebAuthNEncodeGetAssertionResponse;
}

/* ---------------------------------------------------------------- small helpers */
static char *b64_encode(const BYTE *data, DWORD len) {
  DWORD out = 0;
  if (len == 0) { char *e = (char *)calloc(1, 1); return e; }
  if (!CryptBinaryToStringA(data, len, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, NULL, &out)) return NULL;
  char *s = (char *)malloc(out + 1);
  if (!s) return NULL;
  if (!CryptBinaryToStringA(data, len, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, s, &out)) { free(s); return NULL; }
  s[out] = 0;
  return s;
}

static BYTE *b64_decode(const char *s, DWORD *len) {
  DWORD out = 0;
  *len = 0;
  if (!s || !*s) { BYTE *e = (BYTE *)calloc(1, 1); return e; }
  if (!CryptStringToBinaryA(s, 0, CRYPT_STRING_BASE64, NULL, &out, NULL, NULL)) return NULL;
  BYTE *b = (BYTE *)malloc(out + 1);
  if (!b) return NULL;
  if (!CryptStringToBinaryA(s, 0, CRYPT_STRING_BASE64, b, &out, NULL, NULL)) { free(b); return NULL; }
  *len = out;
  return b;
}

/* base64 of UTF-8 -> newly allocated UTF-16 string */
static WCHAR *b64_to_wide(const char *s) {
  DWORD n = 0;
  BYTE *u = b64_decode(s, &n);
  if (!u) return NULL;
  int w = MultiByteToWideChar(CP_UTF8, 0, (const char *)u, (int)n, NULL, 0);
  WCHAR *out = (WCHAR *)calloc((size_t)w + 1, sizeof(WCHAR));
  if (out && w > 0) MultiByteToWideChar(CP_UTF8, 0, (const char *)u, (int)n, out, w);
  free(u);
  return out;
}

/* Flat JSON written by the app: every value is a plain token or base64, never escaped. */
static char *json_get(const char *json, const char *key) {
  char pat[64];
  snprintf(pat, sizeof pat, "\"%s\":\"", key);
  const char *p = strstr(json, pat);
  if (!p) return NULL;
  p += strlen(pat);
  const char *e = strchr(p, '"');
  if (!e) return NULL;
  size_t n = (size_t)(e - p);
  char *out = (char *)malloc(n + 1);
  if (!out) return NULL;
  memcpy(out, p, n);
  out[n] = 0;
  return out;
}

static void print_hr_json(const char *what, HRESULT hr) {
  printf("{\"ok\":%s,\"step\":\"%s\",\"hr\":\"0x%08lX\"}\n", SUCCEEDED(hr) ? "true" : "false", what, (unsigned long)hr);
}

/* ---------------------------------------------------------------- pipe to the 169 app */
static CRITICAL_SECTION g_opLock;
static volatile HANDLE g_pipe = INVALID_HANDLE_VALUE;
static volatile LONG g_cancelled;
static volatile LONG g_objects;
static volatile LONGLONG g_lastActivity;

static void touch_activity(void) { g_lastActivity = (LONGLONG)GetTickCount64(); }

static void pipe_name(WCHAR *out, size_t cap) {
  WCHAR user[257] = L"user";
  DWORD n = 257;
  GetUserNameW(user, &n);
  for (WCHAR *c = user; *c; c++) {
    if (!((*c >= L'a' && *c <= L'z') || (*c >= L'A' && *c <= L'Z') || (*c >= L'0' && *c <= L'9'))) *c = L'_';
  }
  _snwprintf(out, cap, L"\\\\.\\pipe\\pm169-passkey-%s", user);
  out[cap - 1] = 0;
}

static void launch_app(void) {
  WCHAR self[MAX_PATH], exe[MAX_PATH];
  if (!GetModuleFileNameW(NULL, self, MAX_PATH)) return;
  WCHAR *slash = wcsrchr(self, L'\\');
  if (!slash) return;
  *slash = 0;
  _snwprintf(exe, MAX_PATH, L"%s\\169 Password Manager.exe", self);
  exe[MAX_PATH - 1] = 0;
  ShellExecuteW(NULL, L"open", exe, L"--passkey", self, SW_SHOWNORMAL);
}

static HANDLE connect_app(BOOL launch) {
  WCHAR name[300];
  pipe_name(name, 300);
  for (int attempt = 0; attempt < 120; attempt++) {
    HANDLE h = CreateFileW(name, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL);
    if (h != INVALID_HANDLE_VALUE) return h;
    if (!launch) return INVALID_HANDLE_VALUE;
    if (attempt == 0) launch_app();
    if (g_cancelled) return INVALID_HANDLE_VALUE;
    Sleep(250); /* up to 30 s for the app to start */
  }
  return INVALID_HANDLE_VALUE;
}

static BOOL pipe_write_line(HANDLE h, const char *line) {
  DWORD w = 0, len = (DWORD)strlen(line);
  if (!WriteFile(h, line, len, &w, NULL) || w != len) return FALSE;
  return WriteFile(h, "\n", 1, &w, NULL) && w == 1;
}

/* Reads one '\n'-terminated line (max 4 MB). Caller frees. */
static char *pipe_read_line(HANDLE h) {
  size_t cap = 4096, len = 0;
  char *buf = (char *)malloc(cap);
  if (!buf) return NULL;
  for (;;) {
    char c;
    DWORD r = 0;
    if (!ReadFile(h, &c, 1, &r, NULL) || r == 0) { free(buf); return NULL; }
    if (c == '\n') break;
    if (len + 2 > cap) {
      if (cap > (4u << 20)) { free(buf); return NULL; }
      cap *= 2;
      char *nb = (char *)realloc(buf, cap);
      if (!nb) { free(buf); return NULL; }
      buf = nb;
    }
    buf[len++] = c;
  }
  buf[len] = 0;
  return buf;
}

static HRESULT hr_from_reply(const char *reply) {
  char *hr = json_get(reply, "hr");
  HRESULT out = E_FAIL;
  if (hr) { out = (HRESULT)strtoul(hr, NULL, 16); free(hr); }
  return FAILED(out) ? out : E_FAIL;
}

/* Windows Hello check requested by the app; the signed result goes back for the app to verify. */
static BOOL do_user_verification(HANDLE h, const char *reply, HWND callerHwnd, const GUID *tx) {
  char *user = json_get(reply, "user");
  char *hint = json_get(reply, "hint");
  char *hwndStr = json_get(reply, "hwnd");
  WCHAR *wUser = user ? b64_to_wide(user) : NULL;
  WCHAR *wHint = hint ? b64_to_wide(hint) : NULL;
  HWND hwnd = callerHwnd;
  if (hwndStr && *hwndStr) hwnd = (HWND)(ULONG_PTR)_strtoui64(hwndStr, NULL, 10);
  WEBAUTHN_PLUGIN_USER_VERIFICATION_REQUEST req = {hwnd, tx, wUser, wHint};
  DWORD cb = 0;
  PBYTE pb = NULL;
  HRESULT hr = pWebAuthNPluginPerformUserVerification ? pWebAuthNPluginPerformUserVerification(&req, &cb, &pb) : E_NOTIMPL;
  char line[256];
  BOOL ok;
  if (SUCCEEDED(hr) && pb) {
    char *sig = b64_encode(pb, cb);
    size_t n = strlen(sig ? sig : "") + 64;
    char *msg = (char *)malloc(n);
    snprintf(msg, n, "{\"t\":\"uv\",\"sig\":\"%s\"}", sig ? sig : "");
    ok = pipe_write_line(h, msg);
    free(msg);
    free(sig);
    if (pWebAuthNPluginFreeUserVerificationResponse) pWebAuthNPluginFreeUserVerificationResponse(pb);
  } else {
    snprintf(line, sizeof line, "{\"t\":\"uv\",\"hr\":\"%08lX\"}", (unsigned long)hr);
    ok = pipe_write_line(h, line);
  }
  free(user); free(hint); free(hwndStr); free(wUser); free(wHint);
  return ok;
}

static HRESULT encode_make_credential(const char *reply, PWEBAUTHN_PLUGIN_OPERATION_RESPONSE resp) {
  char *ad = json_get(reply, "authData");
  DWORD cbAd = 0;
  BYTE *pbAd = ad ? b64_decode(ad, &cbAd) : NULL;
  free(ad);
  if (!pbAd || cbAd < 37) { free(pbAd); return E_FAIL; }
  WEBAUTHN_CREDENTIAL_ATTESTATION att;
  memset(&att, 0, sizeof att);
  att.dwVersion = WEBAUTHN_CREDENTIAL_ATTESTATION_CURRENT_VERSION;
  att.pwszFormatType = WEBAUTHN_ATTESTATION_TYPE_NONE;
  att.cbAuthenticatorData = cbAd;
  att.pbAuthenticatorData = pbAd;
  DWORD cbOut = 0;
  BYTE *pbOut = NULL;
  HRESULT hr = pWebAuthNEncodeMakeCredentialResponse(&att, &cbOut, &pbOut);
  free(pbAd);
  if (FAILED(hr)) return hr;
  resp->cbEncodedResponse = cbOut;
  resp->pbEncodedResponse = pbOut;
  return S_OK;
}

static HRESULT encode_get_assertion(const char *reply, PWEBAUTHN_PLUGIN_OPERATION_RESPONSE resp) {
  char *s_ad = json_get(reply, "authData"), *s_sig = json_get(reply, "sig"), *s_id = json_get(reply, "credId");
  char *s_uid = json_get(reply, "userId"), *s_un = json_get(reply, "userName"), *s_dn = json_get(reply, "displayName");
  DWORD cbAd = 0, cbSig = 0, cbId = 0, cbUid = 0;
  BYTE *pbAd = s_ad ? b64_decode(s_ad, &cbAd) : NULL;
  BYTE *pbSig = s_sig ? b64_decode(s_sig, &cbSig) : NULL;
  BYTE *pbId = s_id ? b64_decode(s_id, &cbId) : NULL;
  BYTE *pbUid = s_uid ? b64_decode(s_uid, &cbUid) : NULL;
  WCHAR *wUn = s_un ? b64_to_wide(s_un) : NULL;
  WCHAR *wDn = s_dn ? b64_to_wide(s_dn) : NULL;
  HRESULT hr = E_FAIL;
  if (pbAd && cbAd >= 37 && pbSig && cbSig > 0 && pbId && cbId > 0) {
    WEBAUTHN_USER_ENTITY_INFORMATION user;
    memset(&user, 0, sizeof user);
    user.dwVersion = WEBAUTHN_USER_ENTITY_INFORMATION_CURRENT_VERSION;
    user.cbId = cbUid;
    user.pbId = pbUid;
    user.pwszName = wUn;
    user.pwszDisplayName = wDn;
    WEBAUTHN_CTAPCBOR_GET_ASSERTION_RESPONSE r;
    memset(&r, 0, sizeof r);
    r.WebAuthNAssertion.dwVersion = WEBAUTHN_ASSERTION_CURRENT_VERSION;
    r.WebAuthNAssertion.Credential.dwVersion = WEBAUTHN_CREDENTIAL_CURRENT_VERSION;
    r.WebAuthNAssertion.Credential.cbId = cbId;
    r.WebAuthNAssertion.Credential.pbId = pbId;
    r.WebAuthNAssertion.Credential.pwszCredentialType = WEBAUTHN_CREDENTIAL_TYPE_PUBLIC_KEY;
    r.WebAuthNAssertion.cbAuthenticatorData = cbAd;
    r.WebAuthNAssertion.pbAuthenticatorData = pbAd;
    r.WebAuthNAssertion.cbSignature = cbSig;
    r.WebAuthNAssertion.pbSignature = pbSig;
    r.WebAuthNAssertion.cbUserId = cbUid;
    r.WebAuthNAssertion.pbUserId = pbUid;
    r.pUserInformation = cbUid ? &user : NULL;
    r.dwNumberOfCredentials = 1;
    DWORD cbOut = 0;
    BYTE *pbOut = NULL;
    hr = pWebAuthNEncodeGetAssertionResponse(&r, &cbOut, &pbOut);
    if (SUCCEEDED(hr)) {
      resp->cbEncodedResponse = cbOut;
      resp->pbEncodedResponse = pbOut;
    }
  }
  free(s_ad); free(s_sig); free(s_id); free(s_uid); free(s_un); free(s_dn);
  free(pbAd); free(pbSig); free(pbId); free(pbUid); free(wUn); free(wDn);
  return hr;
}

/* One MakeCredential / GetAssertion round trip with the app. */
static HRESULT run_operation(const char *kind, PCWEBAUTHN_PLUGIN_OPERATION_REQUEST req, PWEBAUTHN_PLUGIN_OPERATION_RESPONSE resp) {
  if (!resp) return E_INVALIDARG;
  resp->cbEncodedResponse = 0;
  resp->pbEncodedResponse = NULL;
  if (!req || !req->pbEncodedRequest || req->cbEncodedRequest == 0) return E_INVALIDARG;
  if (!load_webauthn()) return E_NOTIMPL;

  EnterCriticalSection(&g_opLock);
  touch_activity();
  g_cancelled = 0;
  HRESULT hr = E_FAIL;
  HANDLE h = connect_app(TRUE);
  if (h == INVALID_HANDLE_VALUE) { hr = g_cancelled ? NTE_USER_CANCELLED : HRESULT_FROM_WIN32(ERROR_SERVICE_NOT_ACTIVE); goto out; }
  g_pipe = h;

  char *reqB64 = b64_encode(req->pbEncodedRequest, req->cbEncodedRequest);
  char *sigB64 = b64_encode(req->pbRequestSignature, req->cbRequestSignature);
  WCHAR txw[64];
  char tx[64];
  StringFromGUID2(&req->transactionId, txw, 64);
  WideCharToMultiByte(CP_UTF8, 0, txw, -1, tx, sizeof tx, NULL, NULL);
  size_t n = strlen(reqB64 ? reqB64 : "") + strlen(sigB64 ? sigB64 : "") + 256;
  char *msg = (char *)malloc(n);
  snprintf(msg, n, "{\"t\":\"op\",\"kind\":\"%s\",\"req\":\"%s\",\"sig\":\"%s\",\"tx\":\"%s\",\"hwnd\":\"%llu\"}",
           kind, reqB64 ? reqB64 : "", sigB64 ? sigB64 : "", tx, (unsigned long long)(ULONG_PTR)req->hWnd);
  BOOL sent = pipe_write_line(h, msg);
  free(msg); free(reqB64); free(sigB64);
  if (!sent) goto out;

  for (int round = 0; round < 8; round++) {
    char *reply = pipe_read_line(h);
    touch_activity();
    if (!reply) { hr = g_cancelled ? NTE_USER_CANCELLED : E_FAIL; break; }
    char *t = json_get(reply, "t");
    if (t && strcmp(t, "uv") == 0) {
      BOOL ok = do_user_verification(h, reply, req->hWnd, &req->transactionId);
      free(t); free(reply);
      if (!ok) break;
      continue;
    }
    if (t && strcmp(t, "mc") == 0) hr = encode_make_credential(reply, resp);
    else if (t && strcmp(t, "ga") == 0) hr = encode_get_assertion(reply, resp);
    else hr = hr_from_reply(reply);
    free(t); free(reply);
    break;
  }

out:
  if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
  g_pipe = INVALID_HANDLE_VALUE;
  touch_activity();
  LeaveCriticalSection(&g_opLock);
  return hr;
}

/* ---------------------------------------------------------------- IPluginAuthenticator (C COM object) */
typedef struct {
  IPluginAuthenticator iface;
  LONG ref;
} PM169Plugin;

static HRESULT STDMETHODCALLTYPE pa_QueryInterface(IPluginAuthenticator *This, REFIID riid, void **ppv) {
  if (!ppv) return E_POINTER;
  if (IsEqualIID(riid, &IID_IUnknown) || IsEqualIID(riid, &IID_PM169PluginAuthenticator)) {
    *ppv = This;
    This->lpVtbl->AddRef(This);
    return S_OK;
  }
  *ppv = NULL;
  return E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE pa_AddRef(IPluginAuthenticator *This) {
  return (ULONG)InterlockedIncrement(&((PM169Plugin *)This)->ref);
}
static ULONG STDMETHODCALLTYPE pa_Release(IPluginAuthenticator *This) {
  PM169Plugin *p = (PM169Plugin *)This;
  LONG r = InterlockedDecrement(&p->ref);
  if (r == 0) { free(p); InterlockedDecrement(&g_objects); touch_activity(); }
  return (ULONG)r;
}
static HRESULT STDMETHODCALLTYPE pa_MakeCredential(IPluginAuthenticator *This, PCWEBAUTHN_PLUGIN_OPERATION_REQUEST req, PWEBAUTHN_PLUGIN_OPERATION_RESPONSE resp) {
  (void)This;
  return run_operation("create", req, resp);
}
static HRESULT STDMETHODCALLTYPE pa_GetAssertion(IPluginAuthenticator *This, PCWEBAUTHN_PLUGIN_OPERATION_REQUEST req, PWEBAUTHN_PLUGIN_OPERATION_RESPONSE resp) {
  (void)This;
  return run_operation("get", req, resp);
}
static HRESULT STDMETHODCALLTYPE pa_CancelOperation(IPluginAuthenticator *This, PCWEBAUTHN_PLUGIN_CANCEL_OPERATION_REQUEST req) {
  (void)This; (void)req;
  g_cancelled = 1;
  HANDLE h = g_pipe;
  if (h != INVALID_HANDLE_VALUE) {
    DWORD w = 0;
    const char *m = "{\"t\":\"cancel\"}\n";
    WriteFile(h, m, (DWORD)strlen(m), &w, NULL);
    CancelIoEx(h, NULL);
  }
  return S_OK;
}
static HRESULT STDMETHODCALLTYPE pa_GetLockStatus(IPluginAuthenticator *This, PLUGIN_LOCK_STATUS *status) {
  (void)This;
  if (!status) return E_POINTER;
  *status = PluginLocked;
  touch_activity();
  HANDLE h = connect_app(FALSE);
  if (h == INVALID_HANDLE_VALUE) return S_OK;
  if (pipe_write_line(h, "{\"t\":\"lock\"}")) {
    char *reply = pipe_read_line(h);
    if (reply) {
      char *locked = json_get(reply, "locked");
      if (locked && strcmp(locked, "0") == 0) *status = PluginUnlocked;
      free(locked);
      free(reply);
    }
  }
  CloseHandle(h);
  return S_OK;
}

static IPluginAuthenticatorVtbl g_paVtbl = {
  pa_QueryInterface, pa_AddRef, pa_Release, pa_MakeCredential, pa_GetAssertion, pa_CancelOperation, pa_GetLockStatus
};

/* ---------------------------------------------------------------- class factory */
static HRESULT STDMETHODCALLTYPE cf_QueryInterface(IClassFactory *This, REFIID riid, void **ppv) {
  if (!ppv) return E_POINTER;
  if (IsEqualIID(riid, &IID_IUnknown) || IsEqualIID(riid, &IID_IClassFactory)) { *ppv = This; return S_OK; }
  *ppv = NULL;
  return E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE cf_AddRef(IClassFactory *This) { (void)This; return 2; }
static ULONG STDMETHODCALLTYPE cf_Release(IClassFactory *This) { (void)This; return 1; }
static HRESULT STDMETHODCALLTYPE cf_CreateInstance(IClassFactory *This, IUnknown *outer, REFIID riid, void **ppv) {
  (void)This;
  if (!ppv) return E_POINTER;
  *ppv = NULL;
  if (outer) return CLASS_E_NOAGGREGATION;
  PM169Plugin *p = (PM169Plugin *)calloc(1, sizeof *p);
  if (!p) return E_OUTOFMEMORY;
  p->iface.lpVtbl = &g_paVtbl;
  p->ref = 1;
  InterlockedIncrement(&g_objects);
  touch_activity();
  HRESULT hr = pa_QueryInterface(&p->iface, riid, ppv);
  pa_Release(&p->iface);
  return hr;
}
static HRESULT STDMETHODCALLTYPE cf_LockServer(IClassFactory *This, BOOL lock) {
  (void)This;
  if (lock) InterlockedIncrement(&g_objects); else InterlockedDecrement(&g_objects);
  touch_activity();
  return S_OK;
}
static IClassFactoryVtbl g_cfVtbl = {cf_QueryInterface, cf_AddRef, cf_Release, cf_CreateInstance, cf_LockServer};
static IClassFactory g_factory = {&g_cfVtbl};

static int serve(void) {
  HRESULT hr = CoInitializeEx(NULL, COINIT_MULTITHREADED);
  if (FAILED(hr)) return 1;
  DWORD cookie = 0;
  hr = CoRegisterClassObject(&CLSID_PM169Passkey, (IUnknown *)&g_factory, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE, &cookie);
  if (FAILED(hr)) { CoUninitialize(); return 2; }
  touch_activity();
  /* Stay while Windows holds objects; leave after 3 idle minutes. */
  for (;;) {
    Sleep(1000);
    LONGLONG idle = (LONGLONG)GetTickCount64() - g_lastActivity;
    if (g_objects <= 0 && idle > 180000) break;
  }
  CoRevokeClassObject(cookie);
  CoUninitialize();
  return 0;
}

/* ---------------------------------------------------------------- management commands */
static int cmd_register(void) {
  if (!load_webauthn()) { print_hr_json("load", E_NOTIMPL); return 3; }
  AUTHENTICATOR_STATE st = AuthenticatorState_Disabled;
  HRESULT hr = pWebAuthNPluginGetAuthenticatorState(&CLSID_PM169Passkey, &st);
  if (SUCCEEDED(hr) && pWebAuthNPluginUpdateAuthenticatorDetails) {
    WEBAUTHN_PLUGIN_UPDATE_AUTHENTICATOR_DETAILS up = {
      PM169_NAME, &CLSID_PM169Passkey, &CLSID_PM169Passkey, PM169_LOGO_SVG_B64, PM169_LOGO_SVG_B64,
      (DWORD)sizeof kAuthenticatorInfo, kAuthenticatorInfo, 0, NULL
    };
    hr = pWebAuthNPluginUpdateAuthenticatorDetails(&up);
    print_hr_json("update", hr);
    return SUCCEEDED(hr) ? 0 : 4;
  }
  WEBAUTHN_PLUGIN_ADD_AUTHENTICATOR_OPTIONS opt = {
    PM169_NAME, &CLSID_PM169Passkey, PM169_RPID, PM169_LOGO_SVG_B64, PM169_LOGO_SVG_B64,
    (DWORD)sizeof kAuthenticatorInfo, kAuthenticatorInfo, 0, NULL
  };
  PWEBAUTHN_PLUGIN_ADD_AUTHENTICATOR_RESPONSE r = NULL;
  hr = pWebAuthNPluginAddAuthenticator(&opt, &r);
  if (r && pWebAuthNPluginFreeAddAuthenticatorResponse) pWebAuthNPluginFreeAddAuthenticatorResponse(r);
  print_hr_json("add", hr);
  return SUCCEEDED(hr) ? 0 : 5;
}

static int cmd_state(void) {
  if (!load_webauthn()) { printf("{\"supported\":false}\n"); return 0; }
  AUTHENTICATOR_STATE st = AuthenticatorState_Disabled;
  HRESULT hr = pWebAuthNPluginGetAuthenticatorState(&CLSID_PM169Passkey, &st);
  printf("{\"supported\":true,\"registered\":%s,\"enabled\":%s,\"hr\":\"0x%08lX\"}\n",
         SUCCEEDED(hr) ? "true" : "false", (SUCCEEDED(hr) && st == AuthenticatorState_Enabled) ? "true" : "false", (unsigned long)hr);
  return 0;
}

static int cmd_unregister(void) {
  if (!load_webauthn() || !pWebAuthNPluginRemoveAuthenticator) { print_hr_json("load", E_NOTIMPL); return 3; }
  HRESULT hr = pWebAuthNPluginRemoveAuthenticator(&CLSID_PM169Passkey);
  print_hr_json("remove", hr);
  return SUCCEEDED(hr) ? 0 : 6;
}

static int cmd_key(BOOL uv) {
  if (!load_webauthn()) { print_hr_json("load", E_NOTIMPL); return 3; }
  DWORD cb = 0;
  PBYTE pb = NULL;
  HRESULT hr = uv ? (pWebAuthNPluginGetUserVerificationPublicKey ? pWebAuthNPluginGetUserVerificationPublicKey(&CLSID_PM169Passkey, &cb, &pb) : E_NOTIMPL)
                  : (pWebAuthNPluginGetOperationSigningPublicKey ? pWebAuthNPluginGetOperationSigningPublicKey(&CLSID_PM169Passkey, &cb, &pb) : E_NOTIMPL);
  if (FAILED(hr) || !pb) { print_hr_json(uv ? "uvkey" : "opkey", FAILED(hr) ? hr : E_FAIL); return 7; }
  char *s = b64_encode(pb, cb);
  printf("{\"ok\":true,\"key\":\"%s\"}\n", s ? s : "");
  free(s);
  if (pWebAuthNPluginFreePublicKeyResponse) pWebAuthNPluginFreePublicKeyResponse(pb);
  return 0;
}

static char *trim_line(char *s) {
  size_t n = strlen(s);
  while (n && (s[n - 1] == '\n' || s[n - 1] == '\r')) s[--n] = 0;
  return s;
}

static int cmd_creds(void) {
  if (!load_webauthn() || !pWebAuthNPluginAuthenticatorAddCredentials || !pWebAuthNPluginAuthenticatorRemoveAllCredentials) {
    print_hr_json("load", E_NOTIMPL);
    return 3;
  }
  enum { MAXC = 2000 };
  WEBAUTHN_PLUGIN_CREDENTIAL_DETAILS *list = (WEBAUTHN_PLUGIN_CREDENTIAL_DETAILS *)calloc(MAXC, sizeof *list);
  if (!list) return 8;
  DWORD count = 0;
  static char line[65536];
  while (count < MAXC && fgets(line, sizeof line, stdin)) {
    trim_line(line);
    if (!*line) continue;
    char *f[6] = {0};
    int k = 0;
    char *p = line;
    f[k++] = p;
    while (*p && k < 6) { if (*p == '\t') { *p = 0; f[k++] = p + 1; } p++; }
    if (k < 6) continue;
    WEBAUTHN_PLUGIN_CREDENTIAL_DETAILS *d = &list[count];
    DWORD cbId = 0, cbUid = 0;
    BYTE *id = b64_decode(f[0], &cbId);
    BYTE *uid = b64_decode(f[3], &cbUid);
    WCHAR *rp = b64_to_wide(f[1]), *rpName = b64_to_wide(f[2]), *un = b64_to_wide(f[4]), *dn = b64_to_wide(f[5]);
    if (!id || !cbId || !uid || !cbUid || !rp || !*rp) { free(id); free(uid); free(rp); free(rpName); free(un); free(dn); continue; }
    d->cbCredentialId = cbId; d->pbCredentialId = id;
    d->pwszRpId = rp; d->pwszRpName = (rpName && *rpName) ? rpName : rp;
    d->cbUserId = cbUid; d->pbUserId = uid;
    d->pwszUserName = un; d->pwszUserDisplayName = dn;
    count++;
  }
  HRESULT hr = pWebAuthNPluginAuthenticatorRemoveAllCredentials(&CLSID_PM169Passkey);
  if (SUCCEEDED(hr) && count > 0) hr = pWebAuthNPluginAuthenticatorAddCredentials(&CLSID_PM169Passkey, count, list);
  printf("{\"ok\":%s,\"count\":%lu,\"hr\":\"0x%08lX\"}\n", SUCCEEDED(hr) ? "true" : "false", (unsigned long)count, (unsigned long)hr);
  /* process exits right after; Windows frees the memory */
  return SUCCEEDED(hr) ? 0 : 9;
}

int wmain(int argc, WCHAR **argv) {
  InitializeCriticalSection(&g_opLock);
  if (argc >= 2) {
    if (_wcsicmp(argv[1], L"-PluginActivated") == 0) return serve();
    if (_wcsicmp(argv[1], L"register") == 0) return cmd_register();
    if (_wcsicmp(argv[1], L"state") == 0) return cmd_state();
    if (_wcsicmp(argv[1], L"unregister") == 0) return cmd_unregister();
    if (_wcsicmp(argv[1], L"opkey") == 0) return cmd_key(FALSE);
    if (_wcsicmp(argv[1], L"uvkey") == 0) return cmd_key(TRUE);
    if (_wcsicmp(argv[1], L"creds") == 0) return cmd_creds();
  }
  printf("{\"ok\":false,\"usage\":\"register|state|unregister|opkey|uvkey|creds|-PluginActivated\"}\n");
  return 64;
}
