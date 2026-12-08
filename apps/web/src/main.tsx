import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { queryClient } from './api/hooks';
import { App } from './App';
import { installLeaveGuard } from './lib/leave-guard';
import './styles/tokens.css';
import './styles/app.css';
import './styles/signature.css';
import './styles/screens.css';
import './styles/shell.css';
import './styles/home.css';
import './styles/routine.css';
import './styles/habits.css';
import './styles/finance.css';
import './styles/vault.css';

installLeaveGuard(window); // antes do roteador (ver leave-guard.ts)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
