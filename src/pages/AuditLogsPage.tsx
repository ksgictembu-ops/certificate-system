import React, { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, Search } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/constants';
import { PageHeader } from '../components/ui';
import type { AuditLogItem } from '../types';

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getAuditLogs({ search: search || undefined, entity_type: entityType || undefined });
      setLogs(list);
    } finally {
      setLoading(false);
    }
  }, [search, entityType]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Audit Logs"
        badge="Immutable Compliance Trail"
        subtitle="Complete chronological record of authentications, registrations, clearances, payments, certificate generation, Director digital signing, and downloads."
      />

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by action, actor name, entity, or payload..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Entities</option>
          <option value="certificates">Certificates</option>
          <option value="digital_signatures">Digital Signatures</option>
          <option value="participants">Participants</option>
          <option value="academic_clearances">Academic Clearances</option>
          <option value="financial_clearances">Financial Clearances</option>
          <option value="payment_transactions">Payment Transactions</option>
          <option value="users">Users</option>
          <option value="campuses">Campuses</option>
          <option value="system_settings">System Settings</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No audit entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Timestamp</th>
                  <th className="px-4 py-3 text-left">Actor & Role</th>
                  <th className="px-4 py-3 text-left">Action</th>
                  <th className="px-4 py-3 text-left">Entity</th>
                  <th className="px-4 py-3 text-left">Details / Recorded Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDateTime(log.created_at)}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{log.actor_name || 'System'}</p>
                      <p className="text-[11px] uppercase text-slate-500">{log.actor_role || 'system'}</p>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-[#0E5528]">{log.action}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{log.entity_type}</td>
                    <td className="px-4 py-3 max-w-md">
                      {log.new_values ? (
                        <code className="block bg-slate-50 border border-slate-200 rounded px-2 py-1 text-[11px] text-slate-700 break-all">
                          {typeof log.new_values === 'string' ? log.new_values : JSON.stringify(log.new_values)}
                        </code>
                      ) : (
                        <span className="text-slate-400 inline-flex items-center gap-1">
                          <FileSpreadsheet className="w-3 h-3" /> Recorded ({log.ip_address || 'internal'})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
