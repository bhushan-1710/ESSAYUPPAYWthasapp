import { useState } from 'react';
import { CampaignsPage } from './pages/CampaignsPage';
import { ContactsPage } from './pages/ContactsPage';
import { HealthPage } from './pages/HealthPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplatesPage } from './pages/TemplatesPage';

type ActiveTab = 'contacts' | 'templates' | 'campaigns' | 'settings' | 'health';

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
            className={`btn btn-sm ${tab === 'campaigns' ? 'btn-primary' : ''}`}
            onClick={() => setTab('campaigns')}
          >
            Campaigns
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
        ) : tab === 'campaigns' ? (
          <CampaignsPage />
        ) : tab === 'settings' ? (
          <SettingsPage />
        ) : (
          <HealthPage />
        )}
      </main>
    </div>
  );
}
