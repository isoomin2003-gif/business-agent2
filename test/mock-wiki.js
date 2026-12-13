// 테스트용 위키백과 API 모의 서버: 검색(list=search), 원문(prop=extracts), 대표 이미지(prop=pageimages|images), 파일 정보(prop=imageinfo)
// 'zzzz'는 결과 없음. 받은 검색어를 기록. 트로트 문서의 이미지는 공정 이용(비자유)이라 쓰지 않아야 함
import http from 'node:http';

const PAGES = {
  보케: '보케는 사진에서 초점이 맞지 않은 부분의 빛이 둥글게 번져 보이는 흐림의 미적 특성을 말한다. 조리개 모양과 렌즈 설계에 따라 달라진다. 밤에 먼 불빛을 찍을 때 두드러진다.',
  '야경 사진': '야경 사진은 밤의 풍경을 찍은 사진이다. 빛이 적어 노출 시간이 길어지고, 손떨림이나 렌즈의 빛 번짐 때문에 불빛이 번져 보일 수 있다. 삼각대를 쓰면 흔들림을 줄일 수 있다.',
  Bokeh: 'In photography, bokeh is the aesthetic quality of the blur produced in out-of-focus parts of an image, especially points of light. It depends on aperture shape and lens design.',
  트로트: '트로트는 한국의 대중가요 장르로, 일정한 리듬과 꺾는 창법이 특징이다. 20세기 초반부터 오랫동안 여러 세대에게 사랑받았다.',
  'Trot (music)': 'Trot is a genre of Korean popular music, known for its repetitive rhythm and emotional vocal style. It is one of the oldest forms of Korean pop music.',
};
const SEARCH = { 보케: ['보케'], '야경 사진': ['야경 사진'], bokeh: ['Bokeh'], 트로트: ['트로트'], 'trot music': ['Trot (music)'] };
// 문서 대표 이미지와 문서 안 이미지
const PAGE_IMAGES = {
  보케: { pageimage: 'Bokeh_lights.jpg', images: ['File:Commons-logo.svg', 'File:Bokeh_lights.jpg', 'File:Aperture_diagram.svg'] },
  '야경 사진': { pageimage: 'Night_city.jpg', images: ['File:Night_city.jpg'] },
  트로트: { pageimage: 'Trot_album_cover.jpg', images: ['File:Trot_album_cover.jpg'] },
  'Trot (music)': { images: [] },
};
const FILES = {
  'File:Bokeh_lights.jpg': { license: 'CC BY-SA 4.0', artist: '<a href="#">Photo Maker</a>', desc: '밤 불빛의 보케' },
  'File:Aperture_diagram.svg': { license: 'Public domain', artist: 'Diagram Author', desc: '조리개 도식' },
  'File:Night_city.jpg': { license: 'CC BY 2.0', artist: 'Night Shooter', desc: '도시 야경' },
  'File:Trot_album_cover.jpg': { license: 'Fair use', artist: 'Label', desc: '앨범 표지' },
};

export function startMockWiki(port = 0) {
  const queries = [];
  let base = '';
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.searchParams;
    if (u.pathname.startsWith('/img/')) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(Buffer.alloc(1024)); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (p.get('list') === 'search') {
      const q = p.get('srsearch') || '';
      queries.push(q);
      return res.end(JSON.stringify({ query: { search: (SEARCH[q] || []).map((title) => ({ title })) } }));
    }
    if (p.get('prop') === 'extracts') {
      const pages = (p.get('titles') || '').split('|').filter((t) => PAGES[t]).map((t) => ({ title: t, extract: PAGES[t] + ' '.repeat(10) + PAGES[t] }));
      return res.end(JSON.stringify({ query: { pages } }));
    }
    if (p.get('prop') === 'pageimages|images') {
      const t = p.get('titles'); const im = PAGE_IMAGES[t] || {};
      return res.end(JSON.stringify({ query: { pages: [{ title: t, pageimage: im.pageimage, images: (im.images || []).map((title) => ({ title })) }] } }));
    }
    if (p.get('generator') === 'search') { // 위키미디어 공용 사진 검색 (대표 사진)
      const q = p.get('gsrsearch') || ''; queries.push(`commons:${q}`);
      const mk = (title, w, h, mime, license, desc, artist = 'Photo Maker', cats = '') => ({ title, imageinfo: [{
        thumburl: `${base}/img/${encodeURIComponent(title.slice(5))}`, descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
        width: w, height: h, mime, extmetadata: { LicenseShortName: { value: license }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, ImageDescription: { value: desc }, Artist: { value: `<a href="//commons.wikimedia.org/wiki/User:${artist}">${artist}</a>` }, Categories: { value: cats } } }] });
      let pages = [];
      if (/dusk|night|lake|city/i.test(q)) pages = [
        mk('File:Emojione 1F333.svg', 2000, 2000, 'image/png', 'CC BY-SA 4.0', 'Deciduous tree emoji'), // 이모지 (제외)
        mk('File:Shop street portrait.jpg', 1000, 1600, 'image/jpeg', 'CC BY-SA 4.0', 'Shop signs at dusk (portrait)'), // 세로 사진 (제외)
        mk('File:Tiny dusk street.jpg', 640, 360, 'image/jpeg', 'CC BY-SA 4.0', 'Small photo of a street at dusk'), // 너무 작음 (제외)
        mk('File:Dusk shopping street poster.jpg', 1920, 1080, 'image/jpeg', 'Fair use', 'Movie poster'), // 공정 이용 (제외)
        mk('File:Tree in a park.jpg', 1920, 1080, 'image/jpeg', 'CC BY 2.0', 'A single tree in a city park in daylight'), // 관련 없음 (AI가 안 고름)
        mk('File:Shopping street at dusk with lit signs.jpg', 1920, 1080, 'image/jpeg', 'CC BY-SA 4.0', 'A shopping street at dusk with illuminated shop signs and lit windows', 'Street Shooter', 'Night in Seoul|Shopping streets'),
      ];
      return res.end(JSON.stringify({ query: { pages } }));
    }
    if (p.get('prop') === 'imageinfo') {
      const pages = (p.get('titles') || '').split('|').map((t) => {
        const f = FILES[t];
        if (!f) return { title: t, missing: true };
        const name = t.replace(/^File:/, '');
        return { title: t, imageinfo: [{
          thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/xx/${name}/800px-${name}${name.endsWith('.svg') ? '.png' : ''}`,
          descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(t)}`,
          extmetadata: { LicenseShortName: { value: f.license }, Artist: { value: f.artist }, ImageDescription: { value: f.desc }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' } },
        }] };
      });
      return res.end(JSON.stringify({ query: { pages } }));
    }
    res.end('{}');
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r({ url: `http://127.0.0.1:${server.address().port}/w/api.php`, queries, close: () => server.close() }); }));
}
