const stopWords = new Set([
  "with", "that", "this", "from", "have", "were", "they", "when", "because", "after", "before",
  "그리고", "그래서", "당시", "기록", "있었다", "있습니다", "있었다고", "했습니다", "하기로", "경험",
  "실제로", "어디서", "같이", "보고", "확인한",
]);

function words(text) {
  const terms = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return new Set(terms.filter(term => {
    const minimum = /\p{Script=Hangul}/u.test(term) ? 2 : 4;
    return term.length >= minimum && /\p{L}/u.test(term) && !stopWords.has(term);
  }));
}

export function makeKnowledgeBase(records) {
  const beans = records.map(record => {
    const [firstLine, ...rest] = record.approved_text.trim().split(/\r?\n/);
    const heading = firstLine.match(/^#{1,6}\s+(.+)/);
    const title = heading ? heading[1] : firstLine.slice(0, 75);
    const body = heading ? rest.join("\n").trim() : record.approved_text;
    return { id: record.id, title, body, keywords: words(record.approved_text), titleWords: words(title) };
  });

  return beans.map(bean => {
    const connections = [];
    for (const other of beans) {
      if (other.id === bean.id) continue;
      const shared = [...bean.keywords].filter(term => other.keywords.has(term));
      const inTitles = shared.filter(term => bean.titleWords.has(term) && other.titleWords.has(term));
      if (!inTitles.length && shared.length < 2) continue;
      const keywords = [...new Set([...inTitles, ...shared])].slice(0, 3);
      connections.push({ id: other.id, keywords, weight: inTitles.length * 2 + shared.length });
    }
    connections.sort((first, second) => second.weight - first.weight || first.id.localeCompare(second.id));
    return { id: bean.id, title: bean.title, body: bean.body, connections: connections.slice(0, 6) };
  });
}
