import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { StandaloneView } from './components/StandaloneView';
import { getStandaloneViewFromLocation } from './sync/tabSync';
import './styles/app.css';

const standaloneView = getStandaloneViewFromLocation();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {standaloneView ? <StandaloneView view={standaloneView} /> : <App />}
  </React.StrictMode>,
);
