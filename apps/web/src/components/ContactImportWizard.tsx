import { useState } from 'react';
import type { ImportConfirmResponse, ImportValidationReport } from '@eassyupaay/shared';
import {
  confirmImportApi,
  getImportReportDownloadUrl,
  previewImportApi,
} from '../services/contactsApi';

interface ContactImportWizardProps {
  onClose: () => void;
  onImported: (message: string) => void;
}

export function ContactImportWizard({ onClose, onImported }: ContactImportWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportValidationReport | null>(null);
  const [confirmResult, setConfirmResult] = useState<ImportConfirmResponse | null>(null);

  const [nameCol, setNameCol] = useState('');
  const [phoneCol, setPhoneCol] = useState('');
  const [tagsCol, setTagsCol] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPreview = async (useManualMapping = false) => {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const result = await previewImportApi(
        file,
        useManualMapping
          ? {
              nameColumn: nameCol || undefined,
              phoneColumn: phoneCol || undefined,
              tagsColumn: tagsCol || undefined,
            }
          : undefined,
      );
      setReport(result);
      setNameCol(result.mapping.nameColumn ?? '');
      setPhoneCol(result.mapping.phoneColumn ?? '');
      setTagsCol(result.mapping.tagsColumn ?? '');
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate file');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!report) return;
    setLoading(true);
    setError(null);
    try {
      const res = await confirmImportApi(report.importToken);
      setConfirmResult(res);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm import');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Import Contacts Wizard">
      <div className="modal-panel modal-wide">
        <div className="modal-header">
          <div>
            <h3>Import Contacts — Step {step} of 3</h3>
            <p className="subtitle">
              {step === 1 && 'Upload a UTF-8 CSV or Excel (.xlsx) spreadsheet'}
              {step === 2 && 'Review validation report before saving'}
              {step === 3 && 'Import completed'}
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={loading}>
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="alert alert-error">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="form-stack">
            <div className="info-banner">
              Only import customers who have an existing relationship and consent to receive
              WhatsApp messages. Nothing is saved until Step 3 confirmation.
            </div>

            <label className="field">
              <span>Select .csv or .xlsx file (max 10 MB)</span>
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose} disabled={loading}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!file || loading}
                onClick={() => void runPreview(false)}
              >
                {loading ? 'Validating…' : 'Validate File'}
              </button>
            </div>
          </div>
        )}

        {step === 2 && report && (
          <div className="form-stack">
            {report.needsManualMapping ? (
              <div className="form-stack">
                <div className="alert alert-warn">
                  Could not automatically detect both Name and Phone columns. Please map them below.
                </div>
                <div className="mapping-grid">
                  <label className="field">
                    <span>Name Column *</span>
                    <select value={nameCol} onChange={(e) => setNameCol(e.target.value)}>
                      <option value="">-- Select column --</option>
                      {report.detectedColumns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Phone Column *</span>
                    <select value={phoneCol} onChange={(e) => setPhoneCol(e.target.value)}>
                      <option value="">-- Select column --</option>
                      {report.detectedColumns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tags Column (optional)</span>
                    <select value={tagsCol} onChange={(e) => setTagsCol(e.target.value)}>
                      <option value="">-- None --</option>
                      {report.detectedColumns.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setStep(1)} disabled={loading}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loading || !nameCol || !phoneCol}
                    onClick={() => void runPreview(true)}
                  >
                    {loading ? 'Re-validating…' : 'Apply Mapping'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="summary-grid">
                  <div className="summary-tile">
                    <span>Total Rows</span>
                    <strong>{report.summary.totalRows}</strong>
                  </div>
                  <div className="summary-tile tile-ok">
                    <span>Valid Ready</span>
                    <strong>{report.summary.validContacts}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Invalid Phones</span>
                    <strong>{report.summary.invalidPhoneNumbers}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Duplicates in File</span>
                    <strong>{report.summary.duplicateInFile}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Already in DB</span>
                    <strong>{report.summary.alreadyInDatabase}</strong>
                  </div>
                  <div className="summary-tile tile-warn">
                    <span>Suppressed</span>
                    <strong>{report.summary.suppressedNumbers}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Missing Names</span>
                    <strong>{report.summary.missingNames}</strong>
                  </div>
                  <div className="summary-tile tile-err">
                    <span>Needs Correction</span>
                    <strong>{report.summary.rowsRequiringCorrection}</strong>
                  </div>
                </div>

                {report.issues.length > 0 && (
                  <div className="issues-section">
                    <div className="issues-header">
                      <strong>Row Findings ({report.issues.length})</strong>
                      <a
                        className="btn btn-sm"
                        href={getImportReportDownloadUrl(report.importToken)}
                        download="import-validation-report.csv"
                      >
                        Download Report CSV
                      </a>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Row</th>
                            <th>Name</th>
                            <th>Phone</th>
                            <th>Status</th>
                            <th>Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.issues.slice(0, 50).map((issue, index) => (
                            <tr key={`${issue.rowNumber}-${index}`}>
                              <td>{issue.rowNumber}</td>
                              <td>{issue.rawName || '—'}</td>
                              <td>{issue.normalizedPhone ?? (issue.rawPhone || '—')}</td>
                              <td>
                                <span className="badge badge-warn">{issue.classification}</span>
                              </td>
                              <td>{issue.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setStep(1)} disabled={loading}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loading || report.summary.validContacts === 0}
                    onClick={() => void handleConfirm()}
                  >
                    {loading
                      ? 'Importing…'
                      : `Confirm Import (${report.summary.validContacts} contacts)`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {step === 3 && confirmResult && (
          <div className="form-stack">
            <div className="alert alert-success">
              Imported <strong>{confirmResult.inserted}</strong> contacts successfully
              {confirmResult.insertedSuppressed > 0
                ? ` (${confirmResult.insertedSuppressed} kept opted out due to suppression list)`
                : ''}
              {confirmResult.skippedExisting > 0
                ? `. Skipped ${confirmResult.skippedExisting} existing contacts.`
                : '.'}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  onImported(`Imported ${confirmResult.inserted} contacts.`)
                }
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
