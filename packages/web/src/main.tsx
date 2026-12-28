import '@kingdom-party/ui/theme.css';
import './page.css';
import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { DevPage } from './DevPage.tsx';
import { DisplayPage } from './DisplayPage.tsx';
import { HostPage } from './HostPage.tsx';
import { PlayerPage } from './PlayerPage.tsx';

const pages: Record<string, ComponentType> = {
  '/host': HostPage,
  '/display': DisplayPage,
  '/dev': DevPage,
};
const Page = pages[location.pathname] ?? PlayerPage;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
