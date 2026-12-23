#include <stdint.h>
#include <stdio.h>
#include <string.h>

int main(void) {
  unsigned char header[4];
  if (fread(header, 1, 4, stdin) != 4) return 0;
  uint32_t size = (uint32_t)header[0] | ((uint32_t)header[1] << 8) | ((uint32_t)header[2] << 16) | ((uint32_t)header[3] << 24);
  if (size > 65536) return 0;
  char body[65537];
  if (fread(body, 1, size, stdin) != size) return 0;
  const char *reply = "{\"ok\":true,\"host\":\"com.onaltiyadokuz.passwordmanager\"}";
  uint32_t out = (uint32_t)strlen(reply);
  unsigned char outHeader[4] = { (unsigned char)(out & 255), (unsigned char)((out >> 8) & 255), (unsigned char)((out >> 16) & 255), (unsigned char)((out >> 24) & 255) };
  fwrite(outHeader, 1, 4, stdout);
  fwrite(reply, 1, out, stdout);
  fflush(stdout);
  return 0;
}
