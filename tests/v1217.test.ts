import assert from "node:assert/strict";
import fs from "node:fs";
import { exportIcs, importIcsFull } from "../src/client/calendar";
import { bmCatOf, bmCounts, bmSuggestions, folderToCat, inBmCat } from "../src/client/bookmarkCats";
import { NO_PASSWORD_CATS } from "../src/client/typeSections";
import { generateInviteCode, inviteId, inviteMessage, looksLikeInviteCode, normalizeInviteCode } from "../src/client/inviteCode";

let passed = 0;
async function main() {
  // 1. codes: readable alphabet, format, uniqueness
  const codes = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const c = generateInviteCode();
    assert.match(c, /^169-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    assert.ok(looksLikeInviteCode(c));
    codes.add(c);
  }
  assert.equal(codes.size, 300);
  passed++;

  // 2. normalisation: case, spaces, dashes, with/without prefix give the same id
  const c = "169-K7QM4-X2PHW";
  assert.equal(normalizeInviteCode(" 169 k7qm4 x2phw "), "K7QM4X2PHW");
  assert.equal(normalizeInviteCode("K7QM4-X2PHW"), "K7QM4X2PHW");
  assert.equal(await inviteId(c), await inviteId("k7qm4x2phw"));
  assert.notEqual(await inviteId(c), await inviteId("169-K7QM4-X2PHX"));
  assert.match(await inviteId(c), /^[0-9a-f]{64}$/);
  assert.ok(!looksLikeInviteCode("169-K7QM4"));
  assert.ok(!looksLikeInviteCode("169-K7QM0-X2PHW"), "0 is not in the alphabet");
  passed++;

  // 3. ready message has the code and the steps
  assert.ok(inviteMessage(c, false).includes(c) && inviteMessage(c, false).includes("Davet kodum var") && inviteMessage(c, false).includes("E-postayla kayıt ol"));
  assert.ok(inviteMessage(c, true).includes(c));
  passed++;

  // 4. rules: invites collection + self allowlist only with a valid code, personal member only
  const rules = fs.readFileSync("firestore.rules", "utf8");
  assert.ok(rules.includes("match /invites/{inviteId}"));
  assert.ok(rules.includes("allow list: if allowlistAdmin();\n      allow create: if allowlistAdmin() && validInvite(request.resource.data);"));
  assert.ok(rules.includes("allow update: if inviteRedeem(inviteId);"));
  assert.ok(rules.includes("allow create: if inviteAllow(request.resource.data, memberEmail);"));
  const allow = rules.slice(rules.indexOf("function inviteAllow"), rules.indexOf("match /invites/{inviteId}"));
  for (const must of ['data.role == "member"', 'data.accountKind == "personal"', "data.office == false", "memberEmail == email()", ".data.used == false", "expiresAt > request.time", "getAfter("]) assert.ok(allow.includes(must), must);
  const redeem = rules.slice(rules.indexOf("function inviteRedeem"), rules.indexOf("function inviteAllow"));
  for (const must of ["resource.data.used == false", "affectedKeys().hasOnly", "usedBy == email()", "existsAfter("]) assert.ok(redeem.includes(must), must);
  passed++;

  // 5. client wiring: admin card, first-run option, redeem in both Google flows, plain code never stored
  const app = fs.readFileSync("src/ui/App.tsx", "utf8");
  const wiz = fs.readFileSync("src/ui/FirstRunWizard.tsx", "utf8");
  const fv = fs.readFileSync("src/lib/firebaseVault.ts", "utf8");
  assert.ok(app.includes("<InviteCodesCard token={account.token} />") && app.includes('data-testid="invite-create"'));
  assert.ok(wiz.includes('data-testid="wizard-invite-btn"') && wiz.includes("setPendingInvite(inviteCode)"));
  // two Google flows + (v1.2.41) e-mail sign-up and the e-mail sign-in after an interrupted sign-up
  assert.equal(fv.split("redeemPendingInvite(session)").length - 1, 4);
  const post = fv.slice(fv.indexOf('key === "POST invites"'), fv.indexOf('key === "DELETE invites"'));
  assert.ok(post.includes("inviteId(code)") && !/\bcode,\s*$|code: code|\{ code\b/m.test(post.split("setDoc(")[1] || ""), "only the hash is stored");
  assert.ok(fv.includes("clearPendingInvite(); // a wrong"));
  passed++;

  // 6. bookmark categories: own field, browser root folders dropped, auto-sort suggestions, never on passwords
  assert.equal(folderToCat("Yer işaretleri çubuğu / İş / Bankalar"), "İş › Bankalar");
  assert.equal(folderToCat("Bookmarks bar"), "");
  const bm = (id: string, name: string, url: string, fields: Record<string, string> = {}) => ({ id, data: { name, url, logins: [], note: "", fields } as never });
  const rows = [bm("1", "Garanti BBVA", "https://www.garantibbva.com.tr", { importedFolder: "Bookmarks bar / Banka" }), bm("2", "YouTube", "https://youtube.com"), bm("3", "x", "https://x.com", { bmCat: "-", importedFolder: "Sosyal" })];
  assert.equal(bmCatOf(rows[0].data), "Banka");
  assert.equal(bmCatOf(rows[2].data), "", "«-» = deliberately uncategorized");
  assert.deepEqual(bmCounts(rows), { named: [["Banka", 1]], none: 2 });
  assert.ok(inBmCat({ fields: { bmCat: "İş › Bankalar" } } as never, "İş"));
  assert.ok(bmSuggestions(rows).every(([, list]) => list.every((r) => r.id !== "1")), "already categorized bookmarks are not re-suggested");
  const appSrc = fs.readFileSync("src/ui/App.tsx", "utf8");
  assert.ok(appSrc.includes("!NO_PASSWORD_CATS.has(sectionOf(it))") && NO_PASSWORD_CATS.has("bookmark"), "password auto-categorize skips bookmarks");
  assert.ok(appSrc.includes("<BookmarkCatBar") && appSrc.includes('only="bookmark"'));
  passed++;

  // 7. calendar clicks, documents tab type, text size, update notification, one shortcut editor, app/passkey chips
  const cal = fs.readFileSync("src/ui/CalendarView.tsx", "utf8");
  assert.ok(cal.includes("if (!dayEvents.length) openNewForDate(cell.date!)") && cal.includes("onContextMenu") && cal.includes('data-testid="cal-menu-delete-confirm"'));
  assert.ok(!cal.includes('"+ Yeni kayıt ekle"'), "no double plus");
  const docs = fs.readFileSync("src/ui/DocumentsView.tsx", "utf8");
  assert.ok(docs.includes('docType: filter === "all" ? "other" : filter') && docs.includes("docTypeName"));
  assert.ok(appSrc.includes('data-testid="text-size"') && appSrc.includes('"pm169.updateNotified"') && appSrc.includes("60 * 60 * 1000"));
  assert.ok(appSrc.includes('data-testid="goto-shortcuts"') && !appSrc.includes('{v.t("set.hotLock")}'));
  assert.ok(appSrc.includes('v.view === "app" || v.view === "passkey") && (catPool'));
  assert.ok(appSrc.includes('.filter(([k, n]) => k && (n > 0 || k === chip))'), 'empty categories hidden in the chip row');
  assert.ok(appSrc.includes('!FIELD_HIDDEN.has(key)') && appSrc.includes('"ekipCats", "ekipShare"') && appSrc.includes('{fieldLabel(key, en'), 'internal fields hidden in details');
  assert.ok(appSrc.includes('data-testid="chip-menu-edit"') && fs.readFileSync("src/ui/CategorySidebar.tsx", "utf8").includes('setModal({ mode: "edit", cat: row.cat }); }}'), 'right-click a category to edit');
  passed++;

  // 8. calendar .ics import (Google style, folded lines, time, place, repeat) + export keeps time/repeat; trash tools
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID=Europe/Istanbul:20270105T143000\r\nDTEND;TZID=Europe/Istanbul:20270105T153000\r\nRRULE:FREQ=WEEKLY;INTERVAL=2\r\nSUMMARY:Diş rand\r\n evusu\r\nLOCATION:Kadıköy\\, İstanbul\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270201\r\nSUMMARY:Doğum günü\r\nRRULE:FREQ=YEARLY\r\nEND:VEVENT\r\nEND:VCALENDAR";
  const ev = importIcsFull(ics);
  assert.equal(ev.length, 2);
  assert.deepEqual([ev[0].title, ev[0].date, ev[0].startTime, ev[0].endTime, ev[0].location, ev[0].recurrence, ev[0].interval], ["Diş randevusu", "2027-01-05", "14:30", "15:30", "Kadıköy, İstanbul", "weekly", 2]);
  assert.ok(ev[1].allDay && ev[1].recurrence === "yearly");
  const z = importIcsFull("BEGIN:VEVENT\r\nDTSTART:20270105T143000Z\r\nSUMMARY:UTC\r\nEND:VEVENT")[0];
  const local = new Date(Date.UTC(2027, 0, 5, 14, 30));
  assert.equal(z.startTime, `${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`, "UTC times shown in local time");
  const out = exportIcs([{ id: "a", date: "2027-01-05", title: "Toplantı", kind: "custom", allDay: false, startTime: "09:00", endTime: "10:00", recurrence: "weekdays", interval: 1 }]);
  assert.ok(out.includes("DTSTART:20270105T090000") && out.includes("RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"));
  const cal2 = fs.readFileSync("src/ui/CalendarView.tsx", "utf8");
  assert.ok(cal2.includes('data-testid="cal-io-modal"') && cal2.includes("already there"));
  const st = fs.readFileSync("src/ui/state.tsx", "utf8");
  assert.ok(st.includes("async function purgeTrash(") && appSrc.includes("<TrashAutoPurge />") && appSrc.includes('data-testid="trash-empty"') && appSrc.includes('"pm169.trashDays"'));
  passed++;

  console.log(`v1.2.17 checks: ${passed}/8 passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });