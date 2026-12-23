// v4.7.1 Çalışan kasa şifresi sıfırlama: yeni anahtar pending’de; yönetici sarmaları yeniler. E2E; sunucu çözmez.
import { ADMIN } from './projectsLogic';

export type ResetStatus = 'pending' | 'done' | 'rejected';
export type ResetReq = { author: string; status: ResetStatus; createdAt?: unknown; decidedBy?: string; decidedAt?: unknown };
export type PendingMeta = { publicKey: string; author: string; createdAt?: unknown };

export const resetReqCreateOk = (me: string, isAdmin: boolean, isEmp: boolean, em: string, d: Pick<ResetReq, 'author' | 'status'>) =>
  isEmp && !isAdmin && me === em && d.author === me && d.status === 'pending';

export const resetReqReadOk = (me: string, isAdmin: boolean, em: string) => isAdmin || me === em;

export const resetReqDecideOk = (me: string, isAdmin: boolean, prev: ResetReq, next: ResetReq, decision: ResetStatus) =>
  isAdmin && prev.status === 'pending' && next.status === decision && (decision === 'done' || decision === 'rejected')
  && next.author === prev.author && next.decidedBy === me;

export const employeePromoteBlocked = (me: string, isAdmin: boolean, em: string, pending: boolean) =>
  pending && me === em && !isAdmin;

export const adminPromoteOk = (me: string, isAdmin: boolean, em: string, pendingPub: string | undefined, nextPub: string, pending: boolean) =>
  isAdmin && me !== em && pending && !!pendingPub && nextPub === pendingPub;

export const replaceEmpWrap = (wraps: Record<string, string>, em: string, next: string) => {
  const o = { ...wraps, [em]: next }; return o;
};

export const entriesNeedingRewrap = <T extends { allowed: string[] }>(docs: T[], em: string) =>
  docs.filter(d => d.allowed.includes(em));

export const adminEmail = ADMIN;
