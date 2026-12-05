import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@openboa/yogurt/button';
import { Yogurt } from '@openboa/yogurt/yogurt';
import '@openboa/yogurt/styles.css';
import { KnowledgeDemo } from './knowledge-demo.jsx';

const dialog = document.querySelector('#copy-dialog');
const prompt = document.querySelector('#install-text');

function InstallControl() {
  const [copied, setCopied] = useState(false);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt.value.trim());
      setCopied(true);
    } catch {
      dialog.showModal();
      prompt.select();
    }
  }

  return (
    <Yogurt appearance="light" material="neutral">
      <Button id="copy-install" size="touch" onClick={copyPrompt}>
        {copied ? '복사했어요 · Codex에 붙여넣기' : 'Codex에서 시작하기'}
      </Button>
      <span className="sr-only" role="status">
        {copied ? '설치 프롬프트를 복사했어요. 내 Codex에 붙여넣으세요.' : ''}
      </span>
    </Yogurt>
  );
}

createRoot(document.querySelector('#install-control')).render(<InstallControl />);
createRoot(document.querySelector('#install-close')).render(
  <Yogurt appearance="light" material="neutral">
    <Button type="submit">닫기</Button>
  </Yogurt>,
);
createRoot(document.querySelector('#knowledge-records')).render(<KnowledgeDemo />);
