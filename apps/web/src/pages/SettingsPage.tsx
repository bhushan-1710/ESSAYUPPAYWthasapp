import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type {
  AppSettings,
  YCloudBalance,
  YCloudPhoneNumber,
  YCloudWaba,
} from '@eassyupaay/shared';
import {
  fetchSettings,
  fetchYCloudBalanceApi,
  saveApiKeyApi,
  testYCloudConnectionApi,
  updateSettingsApi,
} from '../services/settingsApi';

export function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Never pre-populate API key input with a saved secret
  const [apiKeyInput, setApiKeyInput] = useState('');

  const [wabas, setWabas] = useState<YCloudWaba[]>([]);
  const [phoneNumbers, setPhoneNumbers] = useState<YCloudPhoneNumber[]>([]);
  const [balance, setBalance] = useState<YCloudBalance | null>(null);

  const [defaultCountryCode, setDefaultCountryCode] = useState('+91');
  const [backupFolder, setBackupFolder] = useState('./backups');
  const [selectedWabaId, setSelectedWabaId] = useState('');
  const [selectedPhoneNumber, setSelectedPhoneNumber] = useState('');
  const [marketingCost, setMarketingCost] = useState('0.88');
  const [utilityCost, setUtilityCost] = useState('0.125');
  const [authCost, setAuthCost] = useState('0.125');
  const [costCurrency, setCostCurrency] = useState('INR');

  const applySettingsToForm = (data: AppSettings) => {
    setSettings(data);
    setDefaultCountryCode(data.defaultCountryCode);
    setBackupFolder(data.backupFolder);
    setSelectedWabaId(data.selectedWabaId ?? '');
    setSelectedPhoneNumber(data.selectedPhoneNumber ?? '');
    setMarketingCost(String(data.costTable.marketing));
    setUtilityCost(String(data.costTable.utility));
    setAuthCost(String(data.costTable.authentication));
    setCostCurrency(data.costTable.currency);
  };

  const loadSettings = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSettings(signal);
      applySettingsToForm(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSettings(controller.signal);
    return () => controller.abort();
  }, [loadSettings]);

  const handleSaveApiKey = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveApiKeyApi(apiKeyInput);
      setApiKeyInput('');
      await loadSettings();
      setNotice('YCloud API key encrypted and saved securely.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save API key');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      const [conn, bal] = await Promise.all([
        testYCloudConnectionApi(),
        fetchYCloudBalanceApi(),
      ]);
      setWabas(conn.wabaAccounts);
      setPhoneNumbers(conn.phoneNumbers);
      setBalance(bal);
      setNotice(
        `Connected to YCloud. Found ${conn.wabaAccounts.length} WABA account(s) and ${conn.phoneNumbers.length} phone number(s).`,
      );
    } catch (err) {
      setBalance(null);
      setError(err instanceof Error ? err.message : 'YCloud connection test failed');
    } finally {
      setTesting(false);
    }
  };

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSettingsApi({
        defaultCountryCode,
        backupFolder,
        selectedWabaId: selectedWabaId || null,
        selectedPhoneNumber: selectedPhoneNumber || null,
        costTable: {
          marketing: Number(marketingCost),
          utility: Number(utilityCost),
          authentication: Number(authCost),
          currency: costCurrency,
        },
      });
      applySettingsToForm(updated);
      setNotice('Application settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const filteredPhones = selectedWabaId
    ? phoneNumbers.filter((p) => p.wabaId === selectedWabaId)
    : phoneNumbers;

  if (loading) {
    return (
      <section className="card">
        <p className="empty-state">Loading settings…</p>
      </section>
    );
  }

  return (
    <section className="card" aria-label="Settings and YCloud Setup">
      <div className="card-header">
        <div>
          <h2>Settings &amp; YCloud Integration</h2>
          <p className="subtitle">Configure your YCloud API key, sender number, and local defaults</p>
        </div>
        {balance && (
          <span className="badge badge-ok">
            Balance: {balance.amount} {balance.currency}
          </span>
        )}
      </div>

      {settings && !settings.hasApiKey && (
        <div className="info-banner" style={{ marginBottom: '1rem' }}>
          <strong>First-Run Setup:</strong> Enter your YCloud API key below, save it, and click{' '}
          <strong>Test Connection</strong> to select your WhatsApp Business Account and sender
          number.
        </div>
      )}

      {notice && (
        <div role="status" className="alert alert-success">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="alert alert-error">
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleSaveApiKey(e)} className="form-stack" style={{ marginBottom: '1.5rem' }}>
        <label className="field">
          <span>
            YCloud API Key{' '}
            {settings?.hasApiKey ? (
              <span className="badge badge-ok">Configured (DPAPI Encrypted)</span>
            ) : (
              <span className="badge badge-warn">Not Configured</span>
            )}
          </span>
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={settings?.hasApiKey ? 'Enter new API key to replace existing' : 'Enter YCloud API key'}
            autoComplete="off"
          />
        </label>
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={saving || apiKeyInput.trim().length < 8}>
            {saving ? 'Encrypting…' : 'Save API Key'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={testing || !settings?.hasApiKey}
            onClick={() => void handleTestConnection()}
          >
            {testing ? 'Testing…' : 'Test Connection & Fetch Balance'}
          </button>
        </div>
      </form>

      <form onSubmit={(e) => void handleSaveSettings(e)} className="form-stack">
        <div className="mapping-grid">
          <label className="field">
            <span>WhatsApp Business Account (WABA)</span>
            <select
              value={selectedWabaId}
              onChange={(e) => {
                setSelectedWabaId(e.target.value);
                setSelectedPhoneNumber('');
              }}
            >
              <option value="">-- Select WABA --</option>
              {selectedWabaId && !wabas.some((w) => w.id === selectedWabaId) && (
                <option value={selectedWabaId}>{selectedWabaId} (saved)</option>
              )}
              {wabas.map((waba) => (
                <option key={waba.id} value={waba.id}>
                  {waba.name ? `${waba.name} (${waba.id})` : waba.id}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Sender Phone Number</span>
            <select
              value={selectedPhoneNumber}
              onChange={(e) => setSelectedPhoneNumber(e.target.value)}
              disabled={!selectedWabaId}
            >
              <option value="">-- Select Sender Number --</option>
              {selectedPhoneNumber &&
                !filteredPhones.some((p) => p.phoneNumber === selectedPhoneNumber) && (
                  <option value={selectedPhoneNumber}>{selectedPhoneNumber} (saved)</option>
                )}
              {filteredPhones.map((num) => (
                <option key={num.phoneNumber} value={num.phoneNumber}>
                  {num.verifiedName
                    ? `${num.phoneNumber} (${num.verifiedName})`
                    : num.phoneNumber}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mapping-grid">
          <label className="field">
            <span>Default Country Code</span>
            <input
              type="text"
              required
              value={defaultCountryCode}
              onChange={(e) => setDefaultCountryCode(e.target.value)}
            />
          </label>

          <label className="field">
            <span>Backup Folder</span>
            <input
              type="text"
              required
              value={backupFolder}
              onChange={(e) => setBackupFolder(e.target.value)}
            />
          </label>
        </div>

        <div className="mapping-grid">
          <label className="field">
            <span>Marketing Cost / Msg</span>
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={marketingCost}
              onChange={(e) => setMarketingCost(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Utility Cost / Msg</span>
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={utilityCost}
              onChange={(e) => setUtilityCost(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Auth Cost / Msg</span>
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={authCost}
              onChange={(e) => setAuthCost(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Estimate Currency</span>
            <input
              type="text"
              required
              value={costCurrency}
              onChange={(e) => setCostCurrency(e.target.value)}
            />
          </label>
        </div>

        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </form>
    </section>
  );
}
