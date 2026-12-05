import { useEffect, useRef, useState } from 'react';
import { Button } from '@openboa/yogurt/button';
import { Yogurt } from '@openboa/yogurt/yogurt';
import { makeKnowledgeBase } from './knowledge/knowledge.js';

const recentBean = {
  title: document.querySelector('#replay-bean-title').textContent,
  text: document.querySelector('#replay-bean-text').textContent,
};
const examples = [
  recentBean,
  { title: '배포를 월요일로 미룬 이유', text: '금요일 저녁에는 고객 문의에 대응할 사람이 없었다. 롤백 계획은 있었지만, 문제가 생기면 바로 대응할 수 있는 월요일로 배포를 미뤘다.' },
  { title: '기능을 줄여 출시일을 맞춘 경험', text: '가입 화면 개선을 먼저 하기로 했다. 사용자 반응을 확인한 뒤, 편의를 위한 기능 두 가지는 다음 버전으로 넘겼다.' },
  { title: '지표가 올랐는데 실험을 다시 한 이유', text: '가입은 늘었지만 첫날 이탈도 늘었다. 가입 수만 보고 판단하기 어려워, 첫날에 핵심 기능을 쓴 비율을 추가로 확인했다.' },
  { title: '고객 문의가 반복되는 지점을 찾은 방법', text: '가입 화면을 보며 사용자가 어디서 막히는지 문의와 사용 기록을 비교했다. 문의가 가장 많았던 단계의 안내 문구부터 바꿨다.' },
  { title: '팀원이 막힌 일을 먼저 알아챈 계기', text: '며칠째 같은 작업이 진행 중이라 짧게 같이 화면을 봤다. 작업 자체보다 다른 팀의 답을 기다리는 게 문제여서, 필요한 결정을 함께 요청했다.' },
  { title: '사용자가 적은 기능을 유지한 이유', text: '사용 빈도는 낮았지만 일부 고객은 월말마다 이 기능을 썼다. 대체 방법을 준비할 때까지 유지하고, 영향을 받는 고객에게 먼저 알렸다.' },
  { title: '요청받은 기능 대신 문제를 다시 물은 경험', text: '고객은 내보내기 버튼을 원했지만, 실제로는 팀에 매주 현황을 공유해야 했다. 함께 쓰는 화면을 개선해 파일을 매번 만들 필요를 줄였다.' },
  { title: '새 팀에 합류해 가장 먼저 확인한 것', text: '문서를 읽은 뒤 최근에 바뀐 결정 세 가지를 팀원에게 물었다. 기록만으로 알기 어려웠던 우선순위와 당시 제약을 이해할 수 있었다.' },
];
const beans = makeKnowledgeBase(examples.map(({ title, text }, index) => ({
  id: String(index),
  approved_text: '# ' + title + '\n\n' + text,
})));

const brews = [
  { recipient: '김민서', active: true },
  { recipient: '윤서진', active: true },
  { recipient: '박도현', active: false },
  { recipient: '이하린', active: true },
];
const activeBrews = brews.filter(brew => brew.active);
const inactiveBrews = brews.filter(brew => !brew.active);

export function KnowledgeDemo() {
  const root = useRef(null);
  const host = useRef(null);
  const jar = useRef(null);
  const target = useRef(null);
  const rail = useRef(null);
  const labels = useRef(null);
  const scene = useRef(null);
  const detail = useRef(null);
  const exploreButton = useRef(null);
  const [selectedId, setSelectedId] = useState();
  const [browsing, setBrowsing] = useState(false);
  const [visual, setVisual] = useState('loading');
  const selected = beans.find(bean => bean.id === selectedId);
  const view = selected ? 'detail' : browsing ? 'browse' : 'opening';
  const keywords = new Map(selected?.connections.map(connection => [connection.id, connection.keywords]));

  useEffect(() => {
    let mounted = true;
    const entrance = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      entrance.disconnect();
      const image = jar.current;
      try {
        const { mountScene } = await import('./knowledge/scene.js');
        await image.decode().catch(() => {});
        if (!mounted) return;
        scene.current = mountScene({
          host: host.current,
          jar: image,
          target: target.current,
          activeBrews: rail.current,
          labelList: labels.current,
          onSelect: setSelectedId,
          onExplore: () => setBrowsing(true),
          onAvailability: available => setVisual(available ? 'ready' : 'fallback'),
          onEntered: () => setVisual('ready'),
        });
        if (!scene.current.unlock(beans)) setVisual('ready');
      } catch (error) {
        if (!mounted) return;
        console.warn('Could not start the knowledge base scene.', error);
        setVisual('fallback');
      }
    }, { rootMargin: '0px 0px -12% 0px' });
    entrance.observe(root.current);
    return () => {
      mounted = false;
      entrance.disconnect();
      scene.current?.dispose();
    };
  }, []);

  useEffect(() => {
    scene.current?.focus(selected?.id, selected?.connections.map(connection => connection.id), browsing);
  }, [browsing, selected, visual]);

  function selectBean(id, event) {
    setBrowsing(true);
    setSelectedId(id);
    if (event.detail === 0) requestAnimationFrame(() => detail.current?.focus());
  }

  function goBack() {
    if (selected) {
      setSelectedId(undefined);
      requestAnimationFrame(() => labels.current?.querySelector('[data-bean="' + selected.id + '"]')?.focus({ preventScroll: true }));
    } else {
      setBrowsing(false);
      requestAnimationFrame(() => exploreButton.current?.focus({ preventScroll: true }));
    }
  }

  return (
    <Yogurt appearance="light" material="neutral">
      <div
        className="knowledge-layout"
        ref={root}
        data-view={view}
        data-visual={visual}
        onKeyDown={event => { if (event.key === 'Escape' && browsing) goBack(); }}
      >
        <div className="knowledge-stage" ref={host} aria-hidden="true"></div>
        <div className="knowledge-field">
          <header className="knowledge-toolbar" hidden={!browsing}>
            <h2>Beans</h2>
            <Button emphasis="quiet" onClick={goBack}>{selected ? '전체 Bean' : '처음으로'}</Button>
          </header>
          <div className="knowledge-frame">
            <div className="knowledge-target" ref={target} aria-hidden="true"></div>
            <img ref={jar} className="bean-jar" src="./knowledge/bean-jar.svg" width="630" height="840" alt="" loading="lazy" />
            <ul className="knowledge-nodes" ref={labels} aria-label="승인한 Bean" hidden={!browsing && visual !== 'fallback'}>
              {beans.map(bean => (
                <li key={bean.id}>
                  <Button
                    emphasis="quiet"
                    data-bean={bean.id}
                    data-recent={bean.id === beans[0].id || undefined}
                    aria-pressed={bean === selected}
                    aria-description={keywords.has(bean.id) ? '공통 키워드: ' + keywords.get(bean.id).join(', ') : undefined}
                    onClick={event => selectBean(bean.id, event)}
                  >
                    {bean.title}
                  </Button>
                  <small hidden={!keywords.has(bean.id)}>{keywords.get(bean.id)?.join(' · ')}</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="knowledge-intro" hidden={browsing}>
            <p className="replay-label">마이페이지 · 예시</p>
            <h2>나의 지식베이스</h2>
            <p>Roast에서 승인한 Bean {beans.length}개</p>
            <Button
              size="touch"
              ref={exploreButton}
              disabled={visual === 'loading'}
              onClick={event => {
                setBrowsing(true);
                if (event.detail === 0) requestAnimationFrame(() => labels.current?.querySelector('button')?.focus());
              }}
            >
              Bean 펼쳐보기
            </Button>
          </div>
          {selected && (
            <article className="knowledge-detail" aria-labelledby="knowledge-bean-title">
              <h3 id="knowledge-bean-title" ref={detail} tabIndex={-1}>{selected.title}</h3>
              <p>{selected.body}</p>
              {!selected.connections.length && <p className="knowledge-no-links">공통 키워드로 연결된 Bean이 아직 없어요.</p>}
            </article>
          )}
        </div>
        <aside className="knowledge-rail" aria-labelledby="knowledge-brew-title">
          <header className="knowledge-rail-heading">
            <h3 id="knowledge-brew-title">Brew 링크</h3>
            <span>활성 {activeBrews.length}개</span>
          </header>
          <p className="sr-only">활성 링크는 이 지식베이스 전체에 연결돼요. 이름은 링크에 지정한 받는 사람이에요.</p>
          <ul className="knowledge-brews" ref={rail} aria-label="활성 링크에 지정한 받는 사람">
            {activeBrews.map(({ recipient }) => (
              <li key={recipient}>
                <img className="brew-cup" src="./knowledge/coffee.svg" width="28" height="28" alt="" />
                <span>{recipient}</span>
              </li>
            ))}
          </ul>
          <details className="knowledge-inactive">
            <summary>닫힌 링크 {inactiveBrews.length}개</summary>
            <ul aria-label="닫힌 링크에 지정한 받는 사람">
              {inactiveBrews.map(({ recipient }) => <li key={recipient}>{recipient}</li>)}
            </ul>
          </details>
        </aside>
      </div>
    </Yogurt>
  );
}
