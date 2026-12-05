# My Page browser dependencies

These assets are served locally by the static site. The scene uses Three.js r187. The form and buttons are built from [Sourdough's Yogurt controls](https://github.com/openboa-ai/sourdough/blob/5461eb6dd4bb8b350634affdfb1e7a0206fbfb82/apps/client/src/components/ConnectionScreen.tsx).

The Brew cup uses [Yogurt's Coffee Chat project mark](https://github.com/openboa-ai/yogurt/blob/8c0de34/design/assets/projects/coffee.png).

The controls bundle uses the [same Yogurt package](https://github.com/openboa-ai/openboa.ai/blob/ace95b1cb8bd809d1995067c80d9390a141ec956/vendor/openboa-yogurt-0.2.0-local.1.tgz) with React and React DOM 19.3.1. It also emits the package's Rethink Sans files and stylesheet. Install those dependencies in a temporary directory, copy `web/me/controls.jsx` into that directory, then rebuild with esbuild.

```sh
esbuild controls.jsx --bundle --minify --format=esm --jsx=automatic \
  --legal-comments=inline --loader:.woff2=file --asset-names='[name]-[hash]' \
  --define:process.env.NODE_ENV='"production"' \
  --outfile=/path/to/coffee-chat/web/me/vendor/sourdough-controls.js
```
