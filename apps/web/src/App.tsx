import { useState } from 'react';
import { ContactsPage } from './pages/ContactsPage';
import { HealthPage } from './pages/HealthPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplatesPage } from './pages/TemplatesPage';

type ActiveTab = 'contacts' | 'templates' | 'settings' | 'health';

export function App() {
  const [tab, setTab] = useState<ActiveTab>('contacts');

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <h1>EASSYUPAAY.AI</h1>
          <span className="env-pill">Local Broadcast Console</span>
        </div>
        <nav className="nav-tabs" aria-label="Primary Navigation">
          <button
            type="button"
            className={`btn btn-sm ${tab === 'contacts' ? 'btn-primary' : ''}`}
            onClick={() => setTab('contacts')}
          >
            Contacts
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'templates' ? 'btn-primary' : ''}`}
            onClick={() => setTab('templates')}
          >
            Templates
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'settings' ? 'btn-primary' : ''}`}
            onClick={() => setTab('settings')}
          >
            Settings
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'health' ? 'btn-primary' : ''}`}
            onClick={() => setTab('health')}
          >
            System Health
          </button>
        </nav>
      </header>
      <main className="app-main">
        {tab === 'contacts' ? (
          <ContactsPage />
        ) : tab === 'templates' ? (
          <TemplatesPage />
        ) : tab === 'settings' ? (
          <SettingsPage />
        ) : (
          <HealthPage />
        )}
      </main>
    </div>
  );
}
