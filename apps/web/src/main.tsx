import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { LocaleProvider } from './state/locale';
import { ProjectProvider } from './state/project';
import { getStoredLocale } from './i18n';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root was not found');
}

document.documentElement.lang = getStoredLocale();

createRoot(rootElement).render(
  <StrictMode>
    <BrowserRouter>
      <LocaleProvider>
        <ProjectProvider>
          <App />
        </ProjectProvider>
      </LocaleProvider>
    </BrowserRouter>
  </StrictMode>,
);
