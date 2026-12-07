import { HealthPage } from './pages/HealthPage';

export function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>EASSYUPAAY.AI</h1>
        <span className="env-pill">Phase 1 Foundation</span>
      </header>
      <main className="app-main">
        <HealthPage />
      </main>
    </div>
  );
}
