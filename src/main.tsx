import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { getStandaloneViewFromLocation, getSyncIdFromLocation } from './sync/tabSync';
import { startOfflineSupport } from './offline/offlineSupport';
import './styles/app.css';

// Each entry view is its own chunk: pop-out tabs never download Blockly, the editor never
// downloads the circuit/waveform windows until they are opened.
const App = React.lazy(() => import('./App'));
const StandaloneView = React.lazy(() =>
  import('./components/StandaloneView').then((m) => ({ default: m.StandaloneView })),
);

const standaloneView = getStandaloneViewFromLocation();

if (!standaloneView) void startOfflineSupport();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {standaloneView ? (
        <StandaloneView view={standaloneView} syncId={getSyncIdFromLocation()} />
      ) : (
        <App />
      )}
    </Suspense>
  </React.StrictMode>,
);
