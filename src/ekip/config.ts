/** Public Firebase web config for the existing Ekip Merkezi project. Not a secret. */
export const EKIP_FIREBASE = {
  apiKey: "YOUR_TEAM_FIREBASE_WEB_API_KEY",
  authDomain: "your-team-firebase-project.firebaseapp.com",
  projectId: "your-team-firebase-project",
  storageBucket: "your-team-firebase-project.firebasestorage.app",
  messagingSenderId: "000000000001",
  appId: "1:000000000001:web:0000000000000000000001",
};

export const EKIP_ADMIN_EMAIL = "owner@example.com";
export const EKIP_OFFICE_EMAILS = ["office1@example.com", "office2@example.com"] as const;

export function isEkipOfficeEmail(email: string) {
  return (EKIP_OFFICE_EMAILS as readonly string[]).includes(email.toLowerCase());
}

export function ekipAccountId(email: string) {
  return `ekip:${email.toLowerCase()}`;
}
