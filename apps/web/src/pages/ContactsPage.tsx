import { useCallback, useEffect, useState } from 'react';
import type { Contact } from '@eassyupaay/shared';
import { ContactFormModal } from '../components/ContactFormModal';
import { ContactImportWizard } from '../components/ContactImportWizard';
import {
  deleteContactApi,
  fetchContacts,
  fetchContactTags,
} from '../services/contactsApi';

export function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [optOutFilter, setOptOutFilter] = useState<'all' | 'active' | 'opted_out'>('all');
  const [availableTags, setAvailableTags] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [formContact, setFormContact] = useState<Contact | null | undefined>(undefined);
  const [showImport, setShowImport] = useState(false);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [listRes, tags] = await Promise.all([
          fetchContacts(
            {
              search: search.trim() || undefined,
              tag: tagFilter || undefined,
              optedOut: optOutFilter,
              page,
              pageSize,
            },
            signal,
          ),
          fetchContactTags(signal),
        ]);
        setContacts(listRes.items);
        setTotal(listRes.total);
        setAvailableTags(tags);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load contacts');
      } finally {
        setLoading(false);
      }
    },
    [search, tagFilter, optOutFilter, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleDelete = async (contact: Contact) => {
    const confirmed = window.confirm(
      contact.suppressed
        ? `Delete "${contact.name}" (${contact.phone})? Note: their suppression record will remain intact.`
        : `Delete "${contact.name}" (${contact.phone})?`,
    );
    if (!confirmed) return;

    setError(null);
    setNotice(null);
    try {
      await deleteContactApi(contact.id);
      setNotice(`Deleted contact "${contact.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete contact');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="card" aria-label="Contacts Management">
      <div className="card-header">
        <div>
          <h2>Contacts ({total})</h2>
          <p className="subtitle">Manage customer numbers, tags, and opt-out suppression</p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => setShowImport(true)}>
            Import CSV / XLSX
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFormContact(null)}
          >
            + Add Contact
          </button>
        </div>
      </div>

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

      <div className="filters-bar">
        <input
          type="search"
          aria-label="Search contacts"
          placeholder="Search name or phone…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />

        <select
          aria-label="Filter by tag"
          value={tagFilter}
          onChange={(e) => {
            setTagFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Tags</option>
          {availableTags.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by opt-out status"
          value={optOutFilter}
          onChange={(e) => {
            setOptOutFilter(e.target.value as 'all' | 'active' | 'opted_out');
            setPage(1);
          }}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="opted_out">Suppressed / Opted Out</option>
        </select>
      </div>

      {loading ? (
        <p className="empty-state">Loading contacts…</p>
      ) : contacts.length === 0 ? (
        <p className="empty-state">
          No contacts match the current filters. Add a contact or import a spreadsheet to get started.
        </p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Tags</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>{contact.name}</td>
                    <td>{contact.phone}</td>
                    <td>
                      {contact.tags.length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        <div className="tag-list">
                          {contact.tags.map((tag) => (
                            <span key={tag} className="tag-pill">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>{contact.source}</td>
                    <td>
                      {contact.optedOut ? (
                        <span className="badge badge-err">SUPPRESSED</span>
                      ) : (
                        <span className="badge badge-ok">ACTIVE</span>
                      )}
                    </td>
                    <td>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setFormContact(contact)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDelete(contact)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <button
              type="button"
              className="btn btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </>
      )}

      {formContact !== undefined && (
        <ContactFormModal
          contact={formContact}
          onClose={() => setFormContact(undefined)}
          onSaved={(msg) => {
            setFormContact(undefined);
            setNotice(msg);
            void loadData();
          }}
        />
      )}

      {showImport && (
        <ContactImportWizard
          onClose={() => setShowImport(false)}
          onImported={(msg) => {
            setShowImport(false);
            setNotice(msg);
            void loadData();
          }}
        />
      )}
    </section>
  );
}
