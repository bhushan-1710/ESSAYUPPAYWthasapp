import { useState, type FormEvent } from 'react';
import type { Contact } from '@eassyupaay/shared';
import {
  createContactApi,
  resubscribeContactApi,
  updateContactApi,
} from '../services/contactsApi';

interface ContactFormModalProps {
  contact: Contact | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function ContactFormModal({ contact, onClose, onSaved }: ContactFormModalProps) {
  const isEdit = contact !== null;

  const [name, setName] = useState(contact?.name ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [tagsText, setTagsText] = useState(contact?.tags.join(', ') ?? '');
  const [optedOut, setOptedOut] = useState(contact?.optedOut ?? false);

  const [showResubscribe, setShowResubscribe] = useState(false);
  const [resubConfirm, setResubConfirm] = useState(false);
  const [resubReason, setResubReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parseTags = () =>
    tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const tags = parseTags();
      if (isEdit) {
        await updateContactApi(contact.id, {
          name,
          phone,
          tags,
          ...(optedOut && !contact.optedOut ? { optedOut: true } : {}),
        });
        onSaved(`Updated contact "${name.trim()}".`);
      } else {
        await createContactApi({ name, phone, tags, optedOut });
        onSaved(`Added contact "${name.trim()}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResubscribe = async () => {
    if (!contact || !resubConfirm) return;
    setSubmitting(true);
    setError(null);
    try {
      await resubscribeContactApi(contact.id, resubReason);
      onSaved(`Resubscribed "${contact.name}" with audit log.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resubscribe contact');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit Contact' : 'Add Contact'}>
      <div className="modal-panel">
        <div className="modal-header">
          <h3>{isEdit ? 'Edit Contact' : 'Add Contact'}</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={submitting}>
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="alert alert-error">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="form-stack">
          <label className="field">
            <span>Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. राजेश पाटील"
            />
          </label>

          <label className="field">
            <span>Phone (10-digit Indian or +country code)</span>
            <input
              type="text"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9876543210 or +919876543210"
            />
          </label>

          <label className="field">
            <span>Tags (comma separated)</span>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="vip, pune, wholesale"
            />
          </label>

          {(!isEdit || !contact.optedOut) && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={optedOut}
                onChange={(e) => setOptedOut(e.target.checked)}
              />
              <span>Mark as opted out (adds to suppression list)</span>
            </label>
          )}

          {isEdit && contact.optedOut && (
            <div className="suppression-box">
              <div>
                <strong>Suppressed / Opted Out:</strong> This number is on the suppression list and
                cannot be re-enabled by normal editing.
              </div>
              {!showResubscribe ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowResubscribe(true)}
                  disabled={submitting}
                >
                  Explicit Resubscribe…
                </button>
              ) : (
                <div className="resub-panel">
                  <label className="field">
                    <span>Audit Reason (required)</span>
                    <input
                      type="text"
                      value={resubReason}
                      onChange={(e) => setResubReason(e.target.value)}
                      placeholder="Customer requested opt-in via WhatsApp"
                    />
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={resubConfirm}
                      onChange={(e) => setResubConfirm(e.target.checked)}
                    />
                    <span>I confirm the customer explicitly consented to receive messages again</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={submitting || !resubConfirm || resubReason.trim().length < 3}
                    onClick={() => void handleResubscribe()}
                  >
                    Confirm Resubscription
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Contact'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
