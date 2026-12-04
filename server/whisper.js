// 귓속말: 두 사람만 보는 작은 대화
// - 요청: 친구에게는 방·옥상·상점 어디서나(접속 중이면), 친구가 아니면 지금 같은 옥상·상점에 함께 있을 때만
// - 공원에 있는 사람은 요청을 보내거나 받을 수 없음. 공원에 들어가면 대화가 닫힘
// - 상대가 수락하면 두 사람에게만 대화창. 메시지는 서버가 두 참여자의 연결에만 보냄 (같은 장소의 다른 사람에게는 말풍선도 없음)
// - 끝나는 때: 끝내기 · 한 명이 공원에 들어감 · 로그아웃(또는 완전히 접속 종료) · (친구가 아닌 대화) 한 명이 그 장소를 떠남
import crypto from 'node:crypto';

export const WHISPER_MAX = 50;
const REQ_TTL = 60000;
const requests = new Map(); // id → { id, from, to, fromNick, toNick, friends, place, at }
const sessions = new Map(); // id → { id, users: [{ userId, nickname }, ...], friends, place }
let ctx = null; // { emitTo(userId, ev, data), placesOf(userId), together(a, b, place), isOnline(userId), graphemeLength }

const areFriends = async (a, b) => (await import('./friends.js')).areFriends(a, b);
const sessionOf = (userId) => [...sessions.values()].find((s) => s.users.some((u) => u.userId === userId));
const inPark = (userId) => ctx.placesOf(userId).includes('park');
const peerOf = (s, userId) => s.users.find((u) => u.userId !== userId);
const TALK_PLACES = ['rooftop', 'shop'];

export function initWhisper(c) { ctx = c; }

function close(s, reason) {
  if (!sessions.delete(s.id)) return;
  for (const u of s.users) ctx.emitTo(u.userId, 'whisper:closed', { id: s.id, reason });
}
/** 이 사람이 끼어 있는 대화·요청 정리 (공원 입장 · 로그아웃 · 접속 종료) */
export function endWhispersOf(userId, reason) {
  for (const s of [...sessions.values()]) if (s.users.some((u) => u.userId === userId)) close(s, reason);
  for (const r of [...requests.values()]) if (r.from === userId || r.to === userId) {
    requests.delete(r.id);
    ctx.emitTo(r.to, 'whisper:request-gone', { reqId: r.id });
  }
}
/** 장소가 바뀐 뒤: 공원이면 모두 닫고, 친구가 아닌 대화는 둘이 그 장소에 함께 있지 않으면 닫음 */
export function whisperPlaceChanged(userId) {
  if (inPark(userId)) return endWhispersOf(userId, 'park');
  for (const s of [...sessions.values()]) {
    if (s.friends || !s.users.some((u) => u.userId === userId)) continue;
    const [a, b] = s.users;
    if (!ctx.together(a.userId, b.userId, s.place)) close(s, 'left');
  }
}

/** 연결마다 이벤트 연결 */
export function attachWhisper(socket, user) {
  let reqTimes = [], lastSay = 0;
  socket.on('whisper:request', async (data, cb) => {
    const to = String(data?.userId || '');
    const now = Date.now();
    reqTimes = reqTimes.filter((t) => now - t < 60000);
    if (reqTimes.length >= 6) return cb?.({ ok: false, message: '잠시 후 다시 요청해 주세요.' });
    if (!to || to === user.id) return cb?.({ ok: false, message: '나에게는 귓속말을 보낼 수 없어요.' });
    if (inPark(user.id)) return cb?.({ ok: false, message: '공원에서는 귓속말을 할 수 없어요.' });
    if (!ctx.isOnline(to)) return cb?.({ ok: false, message: '지금 접속하지 않은 사람이에요.' });
    if (inPark(to)) return cb?.({ ok: false, message: '상대가 공원에 있어서 지금은 귓속말을 받을 수 없어요.' });
    const mine = sessionOf(user.id);
    if (mine && peerOf(mine, user.id).userId === to) return cb?.({ ok: true, already: true });
    if (mine) return cb?.({ ok: false, message: '이미 다른 사람과 귓속말 중이에요. 대화를 끝낸 뒤 요청해 주세요.' });
    if (sessionOf(to)) return cb?.({ ok: false, message: '상대가 지금 다른 귓속말 중이에요.' });
    const friends = await areFriends(user.id, to);
    const place = friends ? null : TALK_PLACES.find((p) => ctx.together(user.id, to, p));
    if (!friends && !place) return cb?.({ ok: false, message: '친구가 아니면 같은 옥상이나 상점에 있을 때만 귓속말을 보낼 수 있어요.' });
    reqTimes.push(now);
    for (const r of requests.values()) if (r.from === user.id && r.to === to && now - r.at < REQ_TTL) return cb?.({ ok: true, reqId: r.id, pending: true });
    const r = { id: crypto.randomUUID(), from: user.id, to, fromNick: user.nickname, friends, place, at: now };
    requests.set(r.id, r);
    setTimeout(() => { if (requests.delete(r.id)) { ctx.emitTo(r.to, 'whisper:request-gone', { reqId: r.id }); ctx.emitTo(r.from, 'whisper:declined', { reqId: r.id, reason: 'timeout' }); } }, REQ_TTL).unref?.();
    ctx.emitTo(to, 'whisper:incoming', { reqId: r.id, from: { userId: user.id, nickname: user.nickname }, friend: friends });
    cb?.({ ok: true, reqId: r.id });
  });

  socket.on('whisper:respond', (data, cb) => {
    const r = requests.get(String(data?.reqId || ''));
    if (!r || r.to !== user.id) return cb?.({ ok: false, message: '이미 끝난 요청이에요.' });
    requests.delete(r.id);
    if (!data?.accept) { ctx.emitTo(r.from, 'whisper:declined', { reqId: r.id, nickname: user.nickname }); return cb?.({ ok: true }); }
    // 수락하는 순간 다시 확인 (그사이 공원에 갔거나 자리를 떠났을 수 있음)
    const bad = inPark(user.id) || inPark(r.from) ? '공원에서는 귓속말을 할 수 없어요.'
      : !ctx.isOnline(r.from) ? '상대가 접속을 끝냈어요.'
        : sessionOf(user.id) || sessionOf(r.from) ? '이미 다른 귓속말 중이에요.'
          : !r.friends && !ctx.together(user.id, r.from, r.place) ? '상대가 그 장소를 떠났어요.' : null;
    if (bad) { ctx.emitTo(r.from, 'whisper:declined', { reqId: r.id, reason: 'gone' }); return cb?.({ ok: false, message: bad }); }
    const s = { id: crypto.randomUUID(), users: [{ userId: r.from, nickname: r.fromNick }, { userId: user.id, nickname: user.nickname }], friends: r.friends, place: r.place };
    sessions.set(s.id, s);
    for (const u of s.users) ctx.emitTo(u.userId, 'whisper:open', { id: s.id, peer: peerOf(s, u.userId), friend: s.friends });
    cb?.({ ok: true, id: s.id });
  });

  socket.on('whisper:say', (data, cb) => {
    const s = sessions.get(String(data?.id || ''));
    if (!s || !s.users.some((u) => u.userId === user.id)) return cb?.({ ok: false, message: '이미 끝난 귓속말이에요.' });
    const text = String(data?.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return cb?.({ ok: false });
    if (ctx.graphemeLength(text) > WHISPER_MAX) return cb?.({ ok: false, message: `한 번에 ${WHISPER_MAX}자까지 말할 수 있어요.` });
    if (Date.now() - lastSay < 500) return cb?.({ ok: false, message: '조금 천천히 말해 주세요.' });
    lastSay = Date.now();
    const msg = { id: s.id, from: user.id, nickname: user.nickname, text, at: Date.now() };
    for (const u of s.users) ctx.emitTo(u.userId, 'whisper:msg', msg); // 두 사람에게만
    cb?.({ ok: true });
  });

  socket.on('whisper:end', (data, cb) => {
    const s = sessions.get(String(data?.id || ''));
    if (s && s.users.some((u) => u.userId === user.id)) close(s, 'ended');
    cb?.({ ok: true });
  });

  // 새로고침 등으로 다시 연결되면 진행 중인 대화창을 다시 열어 줌
  const s = sessionOf(user.id);
  if (s) socket.emit('whisper:open', { id: s.id, peer: peerOf(s, user.id), friend: s.friends, resumed: true });
}
