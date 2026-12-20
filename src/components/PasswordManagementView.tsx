import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ROLE_DEFINITIONS } from '../lib/authRoles';
import {
  AuthSession,
  AuthStatusResponse,
  changeRolePassword,
  fetchAuthStatus,
  generateRecoveryCode,
} from '../services/wmsService';

interface PasswordManagementViewProps {
  session: AuthSession;
}

type ProtectedRole = 'KEPALA_GUDANG' | 'WAKIL_KEPALA' | 'ADMIN';

export const PasswordManagementView: React.FC<PasswordManagementViewProps> = ({ session }) => {
  const isKepalaOrWakil = session.role === 'KEPALA_GUDANG' || session.role === 'WAKIL_KEPALA';
  const [targetRole, setTargetRole] = useState<ProtectedRole>(
    session.role === 'ADMIN'
      ? 'ADMIN'
      : session.role === 'WAKIL_KEPALA'
        ? 'WAKIL_KEPALA'
        : 'KEPALA_GUDANG',
  );
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);

  // State Form Ganti Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  // State Kode Pemulihan (Lupa Password)
  const [recPassword, setRecPassword] = useState('');
  const [generatingRec, setGeneratingRec] = useState(false);
  const [recError, setRecError] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus(null);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const targetStatus = authStatus?.protectedRoles[targetRole];
  const isTargetViaEnv = Boolean(targetStatus?.viaEnv);
  const needsCurrentPassword = targetRole === session.role;

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (newPassword.length < 6) {
      setPwdError('Password baru minimal harus 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Konfirmasi password baru tidak sama.');
      return;
    }

    setSavingPwd(true);
    try {
      await changeRolePassword({
        currentPassword: needsCurrentPassword ? currentPassword : undefined,
        newPassword,
        targetRole,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdSuccess(
        `Password akun ${ROLE_DEFINITIONS[targetRole].label} berhasil diperbarui.`,
      );
      await loadStatus();
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleGenerateRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    setGeneratedCode('');
    setCopiedCode(false);

    if (needsCurrentPassword && !recPassword) {
      setRecError('Masukkan password Anda saat ini untuk membuat Kode Pemulihan.');
      return;
    }

    setGeneratingRec(true);
    try {
      const res = await generateRecoveryCode({
        currentPassword: needsCurrentPassword ? recPassword : undefined,
        targetRole,
      });
      setGeneratedCode(res.recoveryCode);
      setRecPassword('');
      await loadStatus();
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Gagal membuat Kode Pemulihan.');
    } finally {
      setGeneratingRec(false);
    }
  };

  const handleCopyCode = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      {/* Selector Jabatan khusus Kepala Gudang & Wakil Kepala */}
      {isKepalaOrWakil && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900">
              Pilih Akun Jabatan yang Dikelola
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kepala Gudang dan Wakil Kepala dapat mengganti password dan memperbarui kode pemulihan untuk Kepala Gudang, Wakil Kepala, maupun Admin Gudang.
            </p>
          </div>
          <div className="flex flex-wrap items-center p-1 bg-slate-100 rounded-lg w-fit shrink-0">
            {(['KEPALA_GUDANG', 'WAKIL_KEPALA', 'ADMIN'] as ProtectedRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => {
                  setTargetRole(role);
                  setPwdError('');
                  setPwdSuccess('');
                  setRecError('');
                  setGeneratedCode('');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  targetRole === role
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ROLE_DEFINITIONS[role].label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Form Ganti Password */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                Ganti Password · {ROLE_DEFINITIONS[targetRole].label}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbarui password masuk untuk menjaga keamanan akses jabatan.
              </p>
            </div>
            <KeyRound className="w-5 h-5 text-amber-600 shrink-0" />
          </div>

          {isTargetViaEnv ? (
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 leading-relaxed">
                Password untuk akun <strong>{ROLE_DEFINITIONS[targetRole].label}</strong> saat ini dikelola melalui{' '}
                <strong>Secrets lingkungan server</strong>. Untuk mengubahnya, perbarui nilai{' '}
                <span className="font-mono font-semibold">
                  {targetRole === 'KEPALA_GUDANG'
                    ? 'KEPALA_GUDANG_PASSWORD'
                    : targetRole === 'WAKIL_KEPALA'
                      ? 'WAKIL_KEPALA_PASSWORD'
                      : 'ADMIN_PASSWORD'}
                </span>{' '}
                pada pengaturan Secrets.
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handlePasswordSubmit(e)} className="p-5 space-y-4">
              {pwdError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {pwdError}
                </div>
              )}
              {pwdSuccess && (
                <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{pwdSuccess}</span>
                </div>
              )}

              {needsCurrentPassword ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password Saat Ini
                  </label>
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan password saat ini..."
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                  />
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Anda login sebagai <strong>{ROLE_DEFINITIONS[session.role].label}</strong>. Anda dapat langsung menetapkan password baru untuk akun <strong>{ROLE_DEFINITIONS[targetRole].label}</strong>.
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (minimal 6 karakter)
                </label>
                <div className="relative">
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Masukkan password baru..."
                    required
                    minLength={6}
                    className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                    aria-label={showPasswords ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Password Baru
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ketik ulang password baru..."
                  required
                  minLength={6}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60 whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {savingPwd ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Kode Pemulihan (Untuk Fitur Lupa Password) */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                Kode Pemulihan (Lupa Password)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Digunakan untuk mereset password jika lupa saat berada di halaman login.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
          </div>

          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between text-xs border-b border-slate-100 pb-3">
              <span className="text-slate-600">
                Status Kode Pemulihan ({ROLE_DEFINITIONS[targetRole].label})
              </span>
              <span
                className={`font-semibold ${
                  targetStatus?.hasRecoveryCode ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {targetStatus?.hasRecoveryCode ? 'Aktif Tersimpan' : 'Belum Dibuat'}
              </span>
            </div>

            {generatedCode && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="text-xs font-semibold text-emerald-950">
                  Kode Pemulihan Baru ({ROLE_DEFINITIONS[targetRole].label})
                </div>
                <div className="flex items-center justify-between gap-2 bg-white border border-emerald-300 rounded-lg px-3 py-2">
                  <span className="font-mono text-sm font-bold tracking-wider text-slate-900 select-all">
                    {generatedCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedCode ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
                <p className="text-[11px] text-emerald-900 leading-relaxed">
                  Simpan kode ini di tempat aman. Kode hanya ditampilkan satu kali dan langsung aktif untuk fitur <strong>Lupa Password</strong>.
                </p>
              </div>
            )}

            <form onSubmit={(e) => void handleGenerateRecovery(e)} className="space-y-3">
              {recError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {recError}
                </div>
              )}

              {needsCurrentPassword && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Verifikasi Password Saat Ini
                  </label>
                  <input
                    type="password"
                    value={recPassword}
                    onChange={(e) => setRecPassword(e.target.value)}
                    placeholder="Masukkan password saat ini..."
                    required
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={generatingRec}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generatingRec ? 'animate-spin' : ''}`} />
                {generatingRec
                  ? 'Membuat Kode...'
                  : targetStatus?.hasRecoveryCode
                    ? 'Buat Ulang Kode Pemulihan'
                    : 'Buat Kode Pemulihan'}
              </button>
            </form>

            <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 leading-relaxed space-y-1">
              <div>
                • <strong>Admin Gudang</strong> yang lupa password dapat mereset menggunakan <strong>Kode Pemulihan</strong> atau melalui <strong>Otorisasi Kepala Gudang</strong> pada layar login.
              </div>
              <div>
                • <strong>Kepala Gudang</strong> yang lupa password dapat mereset menggunakan <strong>Kode Pemulihan Kepala Gudang</strong> pada layar login.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
