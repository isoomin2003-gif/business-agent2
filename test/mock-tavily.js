// 테스트용 Tavily 검색 API 모의 서버: POST /search. 받은 요청(검색어·인증 여부)을 기록
//  - '유성우': 공공기관·언론 원문 2건 + 블로그(제외되어야 함) + 요약만 있고 열리지 않는 페이지
//  - '희귀': 출처가 한 곳뿐 (근거 부족 → 재검색, 5번까지)
//  - '한도': 432(무료 사용량 초과)
import http from 'node:http';

const LONG = (s) => `${s} `.repeat(Math.ceil(900 / (s.length + 1))).trim();
export function startMockTavily(port = 0) {
  const calls = [];
  let base = '';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url.startsWith('/page/')) { res.writeHead(404); return res.end(); }
      const j = JSON.parse(body || '{}');
      calls.push({ query: j.query, topic: j.topic, auth: /^Bearer tvly-/.test(req.headers.authorization || ''), exclude: j.exclude_domains || [], raw: j.include_raw_content });
      if (!/^Bearer tvly-/.test(req.headers.authorization || '')) { res.writeHead(401); return res.end('{"detail":{"error":"Unauthorized"}}'); }
      if (/한도/.test(j.query)) { res.writeHead(432); return res.end('{"detail":{"error":"This request exceeds your plan\'s set usage limit."}}'); }
      let results = [];
      if (/유성우/.test(j.query)) results = [
        { title: '12월 쌍둥이자리 유성우 관측 안내', url: 'https://www.kasi.re.kr/kor/publication/post/astro-news/1', content: '쌍둥이자리 유성우 극대기 안내', raw_content: LONG('한국천문연구원은 올해 쌍둥이자리 유성우가 12월 14일 밤 극대기를 맞는다고 밝혔다. 달빛이 적어 관측 조건이 좋다.'), published_date: '2026-12-08' },
        { title: '올해 마지막 유성우, 14일 밤 가장 많이 떨어진다', url: 'https://www.yna.co.kr/view/AKR2026120800000', content: '쌍둥이자리 유성우가 14일 밤 극대기', raw_content: LONG('쌍둥이자리 유성우는 14일 밤 극대기로 시간당 많은 유성을 볼 수 있다고 천문연구원이 전했다. 도심을 벗어나면 더 잘 보인다.'), published_date: '2026-12-09' },
        { title: '유성우 보러 간 후기', url: 'https://blog.naver.com/someone/1', content: '후기', raw_content: LONG('블로그 후기 내용'), published_date: '' },
        { title: '유성우 요약 페이지', url: `${base}/page/summary-only`, content: '요약만 있는 페이지입니다. 원문은 열리지 않습니다. '.repeat(6), raw_content: null, published_date: '' },
      ];
      else if (/희귀/.test(j.query)) results = [
        { title: '희귀 천문 현상 단독 소식', url: 'https://news.example.com/a', content: '한 곳만 보도', raw_content: LONG('한 곳에서만 보도된 희귀 천문 현상 소식이다.'), published_date: '2026-12-01' },
      ];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ query: j.query, results, response_time: 0.1, ...(j.include_usage ? { usage: { credits: 1 } } : {}) }));
    });
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r({ url: base, calls, close: () => server.close() }); }));
}
