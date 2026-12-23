package com.onaltiyadokuz.passwordmanager;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** v1.2.44: same cases as tests/v1244.test.ts (src/client/siteMatch.ts is the reference). */
public class SiteMatchTest {

    @Test
    public void registrableDomain() {
        assertEquals("google.com", AutofillStore.siteOf("accounts.google.com"));
        assertEquals("parasut.com", AutofillStore.siteOf("id.parasut.com"));
        assertEquals("turkiye.gov.tr", AutofillStore.siteOf("giris.turkiye.gov.tr"));
        assertEquals("garanti.com.tr", AutofillStore.siteOf("internetsubesi.garanti.com.tr"));
        assertEquals("192.168.1.1", AutofillStore.siteOf("192.168.1.1"));
    }

    @Test
    public void sameSiteFills() {
        assertTrue(AutofillStore.sameSite("accounts.google.com", "mail.google.com"));
        assertTrue(AutofillStore.sameSite("accounts.google.com", "gmail.com"));
        assertTrue(AutofillStore.sameSite("id.parasut.com", "parasut.com"));
        assertTrue(AutofillStore.sameSite("login.live.com", "outlook.com"));
    }

    @Test
    public void othersStayApart() {
        assertFalse(AutofillStore.sameSite("garanti.com.tr", "akbank.com.tr"));
        assertFalse(AutofillStore.sameSite("alice.github.io", "bob.github.io"));
        assertFalse(AutofillStore.sameSite("google.com.evil.com", "google.com"));
        assertFalse(AutofillStore.sameSite("androidapp://com.bank", "bank.com"));
        assertTrue(AutofillStore.sameSite("androidapp://com.bank", "androidapp://com.bank"));
        assertFalse(AutofillStore.sameSite("com.tr", "x.com.tr"));
    }

    @Test
    public void officialListKeepsCustomersApart() {
        assertFalse(AutofillStore.sameSite("evil.co.il", "bank.co.il"));
        assertFalse(AutofillStore.sameSite("evil.com.ua", "bank.com.ua"));
        assertFalse(AutofillStore.sameSite("evil.com.sg", "bank.com.sg"));
        assertFalse(AutofillStore.sameSite("evil.or.jp", "bank.or.jp"));
        assertFalse(AutofillStore.sameSite("evil.gitlab.io", "me.gitlab.io"));
        assertFalse(AutofillStore.sameSite("evil.r2.dev", "me.r2.dev"));
        assertFalse(AutofillStore.sameSite("evil.webflow.io", "me.webflow.io"));
        assertFalse(AutofillStore.sameSite("evil.replit.app", "me.replit.app"));
        assertFalse(AutofillStore.sameSite("a.b.ck", "c.d.ck"));
        for (String rule : PublicSuffixes.ALL) {
            if (rule.startsWith("!")) continue;
            String end = rule.replace("*", "any");
            assertFalse(end, AutofillStore.sameSite("evil169." + end, "bank169." + end));
            assertTrue(end, AutofillStore.sameSite("login.bank169." + end, "www.bank169." + end));
        }
    }
}
