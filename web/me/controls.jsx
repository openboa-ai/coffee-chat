import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Button } from "@openboa/yogurt/button";
import { TextField } from "@openboa/yogurt/text-field";
import "@openboa/yogurt/styles.css";

export function mountControls() {
  const access = createRoot(document.getElementById("access-controls"));
  const navigation = createRoot(document.getElementById("language-control"));
  const lock = createRoot(document.getElementById("lock-control"));
  return function render(copy, locale) {
    flushSync(() => {
      access.render(
        <form id="view-form" className="form-row">
          <TextField id="viewer-key" className="access-field" label={copy.viewerKey} type="password"
            required autoComplete="off" spellCheck={false} />
          <Button type="submit" tone="brand" emphasis="filled">{copy.view}</Button>
        </form>,
      );
      navigation.render(
        <Button id="language" type="button" emphasis="quiet" size="sm">
          {locale === "ko" ? "English" : "한국어"}
        </Button>,
      );
      lock.render(<Button id="lock" type="button" emphasis="quiet" size="sm">{copy.lock}</Button>);
    });
  };
}
