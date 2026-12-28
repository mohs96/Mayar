import './lib/runtimePolyfills';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import 'katex/dist/katex.min.css';
import App from './App.tsx';
import './index.css';
import { initLanguageSync } from './store/languageStore';
import { registerMiyarPwa } from './lib/pwaRegister';

initLanguageSync();
registerMiyarPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
