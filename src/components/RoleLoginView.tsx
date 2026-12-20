import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCog,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import { ROLE_DEFINITIONS, ROLE_LIST } from '../lib/authRoles';
import {
  AuthSession,
  AuthStatusResponse,
  fetchAuthStatus,
  forgotResetPassword,
  loginWithRole,
  setupRolePassword,
} from '../services/wmsService';
import { UserRole } from '../types/wms';

interface RoleLoginViewProps {
  onAuthenticated: (session: AuthSession) => void;
}

const ROLE_ICON: Record<UserRole, React.ComponentType<{ className?: string }>> = {
  KEPALA_GUDANG: Crown,
  WAKIL_KEPALA: ShieldCheck,
  ADMIN: UserCog,
  FORKLIFT: Wrench,
  KERANI: ClipboardList,
  OB: Sparkles,
  SATPAM: Flame,
};

const ROLE_CARD_STYLE: Record<
  UserRole,
  { iconBg: string; topBar: string; hoverBorder: string; actionText: string }
> = {
  KEPALA_GUDANG: {
    iconBg: 'bg-gradient-to-br from-[#0F3D24] to-[#1A633C] text-amber-300 shadow-xs',
    topBar: 'from-amber-400 via-amber-500 to-emerald-700',
    hoverBorder: 'hover:border-amber-400',
    actionText: 'text-emerald-900',
  },
  WAKIL_KEPALA: {
    iconBg: 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-xs',
    topBar: 'from-emerald-500 to-teal-500',
    hoverBorder: 'hover:border-emerald-400',
    actionText: 'text-emerald-800',
  },
  ADMIN: {
    iconBg: 'bg-gradient-to-br from-sky-600 to-blue-700 text-white shadow-xs',
    topBar: 'from-sky-500 to-blue-600',
    hoverBorder: 'hover:border-sky-400',
    actionText: 'text-sky-800',
  },
  FORKLIFT: {
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xs',
    topBar: 'from-amber-400 to-orange-500',
    hoverBorder: 'hover:border-orange-300',
    actionText: 'text-orange-800',
  },
  KERANI: {
    iconBg: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xs',
    topBar: 'from-indigo-500 to-violet-500',
    hoverBorder: 'hover:border-indigo-300',
    actionText: 'text-indigo-800',
  },
  OB: {
    iconBg: 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-xs',
    topBar: 'from-teal-400 to-emerald-500',
    hoverBorder: 'hover:border-teal-300',
    actionText: 'text-teal-800',
  },
  SATPAM: {
    iconBg: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-xs',
    topBar: 'from-rose-500 to-orange-500',
    hoverBorder: 'hover:border-rose-300',
    actionText: 'text-rose-800',
  },
};

type ProtectedRole = 'KEPALA_GUDANG' | 'WAKIL_KEPALA' | 'ADMIN';

export const RoleLoginView: React.FC<RoleLoginViewProps> = ({ onAuthenticated }) => {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authStatusLoading, setAuthStatusLoading] = useState<boolean>(true);
  const [authStatusError, setAuthStatusError] = useState<string>('');
  const [selectedProtectedRole, setSelectedProtectedRole] = useState<ProtectedRole | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingRole, setLoadingRole] = useState<UserRole | null>(null);
  const [error, setError] = useState('');

  // Simpan sesi sementara agar user bisa menyalin Kode Pemulihan setelah Setup Awal
  const [pendingSetupSession, setPendingSetupSession] = useState<AuthSession | null>(null);
  const [copiedSetupCode, setCopiedSetupCode] = useState(false);

  // Modal Lupa Password
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotRole, setForgotRole] = useState<ProtectedRole>('ADMIN');
  const [forgotMethod, setForgotMethod] = useState<'recovery_code' | 'kepala_gudang_auth'>(
    'recovery_code',
  );
  const [verificationCode, setVerificationCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotShowPassword, setForgotShowPassword] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [rotatedRecoveryCode, setRotatedRecoveryCode] = useState('');
  const [copiedRotatedCode, setCopiedRotatedCode] = useState(false);

  const loadAuthStatus = useCallback(async (): Promise<AuthStatusResponse | null> => {
    setAuthStatusLoading(true);
    setAuthStatusError('');
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
      return status;
    } catch (err) {
      setAuthStatus(null);
      setAuthStatusError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal terhubung ke server untuk memeriksa status login.',
      );
      return null;
    } finally {
      setAuthStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  const openForgotModal = (initialRole: ProtectedRole = 'ADMIN') => {
    setSelectedProtectedRole(null);
    setError('');
    setForgotRole(initialRole);
    setForgotMethod('recovery_code');
    setVerificationCode('');
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setForgotShowPassword(false);
    setForgotError('');
    setForgotSuccess('');
    setRotatedRecoveryCode('');
    setCopiedRotatedCode(false);
    setForgotOpen(true);
  };

  const handleSelectRole = async (role: UserRole) => {
    setError('');
    const def = ROLE_DEFINITIONS[role];
    if (def.requiresPassword) {
      if (!authStatus) {
        setLoadingRole(role);
        const latest = await loadAuthStatus();
        setLoadingRole(null);
        if (!latest) {
          setError('Tidak dapat memeriksa status password. Klik "Coba Lagi" lalu ulangi.');
          return;
        }
      }
      setSelectedProtectedRole(role as ProtectedRole);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setPendingSetupSession(null);
      setCopiedSetupCode(false);
      return;
    }

    setLoadingRole(role);
    try {
      const session = await loginWithRole(role);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoadingRole(null);
    }
  };

  const handleProtectedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProtectedRole) return;
    setError('');

    const roleStatus = authStatus?.protectedRoles[selectedProtectedRole];
    const needsSetup = Boolean(roleStatus?.needsSetup);

    if (needsSetup) {
      if (password.length < 6) {
        setError('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak sama.');
        return;
      }
      setLoadingRole(selectedProtectedRole);
      try {
        const session = await setupRolePassword(selectedProtectedRole, password);
        if (session.recoveryCode) {
          setPendingSetupSession(session);
          await loadAuthStatus();
        } else {
          onAuthenticated(session);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menyimpan password awal.');
      } finally {
        setLoadingRole(null);
      }
      return;
    }

    if (!password) {
      setError('Masukkan password terlebih dahulu.');
      return;
    }

    setLoadingRole(selectedProtectedRole);
    try {
      const session = await loginWithRole(selectedProtectedRole, password);
      onAuthenticated(session);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Password salah.';
      if (/belum diatur/i.test(message)) {
        await loadAuthStatus();
        setPassword('');
        setConfirmPassword('');
        setError('Password jabatan ini belum diatur. Silakan buat password awal di bawah ini.');
      } else {
        setError(message);
      }
    } finally {
      setLoadingRole(null);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');
    setRotatedRecoveryCode('');

    if (!verificationCode.trim()) {
      setForgotError(
        forgotMethod === 'kepala_gudang_auth'
          ? 'Masukkan password Kepala Gudang untuk verifikasi.'
          : 'Masukkan Kode Pemulihan akun.',
      );
      return;
    }
    if (forgotNewPassword.length < 6) {
      setForgotError('Password baru minimal 6 karakter.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotError('Konfirmasi password baru tidak sama.');
      return;
    }

    setForgotLoading(true);
    try {
      const res = await forgotResetPassword({
        role: forgotRole,
        method: forgotRole !== 'KEPALA_GUDANG' ? forgotMethod : 'recovery_code',
        verificationCode: verificationCode.trim(),
        newPassword: forgotNewPassword,
      });
      setForgotSuccess(
        `Password untuk ${ROLE_DEFINITIONS[forgotRole].label} berhasil direset. Silakan masuk menggunakan password baru Anda.`,
      );
      if (res.newRecoveryCode) {
        setRotatedRecoveryCode(res.newRecoveryCode);
      }
      setVerificationCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      await loadAuthStatus();
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Gagal mereset password.');
    } finally {
      setForgotLoading(false);
    }
  };

  const copyText = async (text: string, onDone: (ok: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(true);
    } catch {
      onDone(false);
    }
  };

  const activeProtectedDef = selectedProtectedRole ? ROLE_DEFINITIONS[selectedProtectedRole] : null;
  const activeProtectedNeedsSetup = selectedProtectedRole
    ? Boolean(authStatus?.protectedRoles[selectedProtectedRole]?.needsSetup)
    : false;
  const activeProtectedViaEnv = selectedProtectedRole
    ? Boolean(authStatus?.protectedRoles[selectedProtectedRole]?.viaEnv)
    : false;

  const forgotRoleStatus = authStatus?.protectedRoles[forgotRole];

  return (
    <div className="min-h-screen bg-transparent flex flex-col justify-between">
      <div className="bg-gradient-to-r from-[#0F3D24] via-[#134D2E] to-[#0B3320] text-white border-b-4 border-amber-400 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-[#0F3D24] flex items-center justify-center shrink-0 shadow-md">
              <Warehouse className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Sistem WMS dan Operasional</h1>
              <p className="text-xs text-emerald-200 mt-0.5">Manajemen Stok FIFO, Bongkar Muat, KPI, &amp; Pelaporan Terpadu</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => openForgotModal('ADMIN')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B2E1B] hover:bg-emerald-900 border border-emerald-700/70 text-xs text-amber-300 font-semibold transition-colors whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Lupa Password?</span>
            </button>
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B2E1B] border border-emerald-700/70 text-xs text-emerald-100 font-medium">
              <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0" />
              <span>Akses Berbasis Jabatan Aktif</span>
            </div>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">Pilih Akun Jabatan</h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Setiap jabatan memiliki hak akses menu sesuai tugas masing-masing. Kepala Gudang dan Admin wajib memasukkan password.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openForgotModal('ADMIN')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline underline-offset-4 self-start sm:self-auto whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Lupa Password Admin / Kepala Gudang
          </button>
        </div>

        {authStatusError && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
            <span>{authStatusError}</span>
            <button
              type="button"
              disabled={authStatusLoading}
              onClick={() => void loadAuthStatus()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap self-start sm:self-auto disabled:opacity-60"
            >
              {authStatusLoading ? 'Memeriksa...' : 'Coba Lagi'}
            </button>
          </div>
        )}

        {error && !selectedProtectedRole && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {ROLE_LIST.map((roleDef) => {
            const Icon = ROLE_ICON[roleDef.role];
            const isLoading = loadingRole === roleDef.role;
            const isProtected = roleDef.requiresPassword;
            const roleSetup =
              roleDef.role === 'KEPALA_GUDANG' || roleDef.role === 'ADMIN'
                ? authStatus?.protectedRoles[roleDef.role]?.needsSetup
                : false;

            const roleStyle = ROLE_CARD_STYLE[roleDef.role];
            return (
              <button
                key={roleDef.role}
                type="button"
                disabled={Boolean(loadingRole)}
                onClick={() => void handleSelectRole(roleDef.role)}
                className={`group relative overflow-hidden text-left bg-white border border-slate-200/90 ${roleStyle.hoverBorder} rounded-xl p-5 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-4 disabled:opacity-60`}
              >
                <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${roleStyle.topBar}`} />
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${roleStyle.iconBg}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        isProtected ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {isProtected ? (
                        <>
                          <Lock className="w-3 h-3" />
                          {roleSetup ? 'Atur Password' : 'Wajib Password'}
                        </>
                      ) : (
                        'Akses Langsung'
                      )}
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 mt-3.5 group-hover:text-emerald-950">
                    {roleDef.label}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{roleDef.shortDesc}</p>
                </div>

                <div className={`pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-semibold ${roleStyle.actionText}`}>
                  <span>{roleDef.allowedMenus.length} menu tersedia</span>
                  <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    {isLoading ? 'Memproses...' : 'Masuk'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </main>

      <footer className="py-4 px-6 border-t border-slate-200 bg-white text-center text-xs text-slate-500">
        Sistem WMS dan Operasional · Kontrol Akses Per Jabatan
      </footer>

      {/* Modal Login / Setup Password untuk Kepala Gudang & Admin */}
      {selectedProtectedRole && activeProtectedDef && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold">
                    {pendingSetupSession
                      ? `Simpan Kode Pemulihan · ${activeProtectedDef.label}`
                      : activeProtectedNeedsSetup
                        ? `Buat Password Awal · ${activeProtectedDef.label}`
                        : `Login ${activeProtectedDef.label}`}
                  </h3>
                  <p className="text-[11px] text-emerald-200">
                    {pendingSetupSession
                      ? 'Catat kode ini untuk mereset password jika suatu saat lupa.'
                      : activeProtectedNeedsSetup
                        ? 'Password belum pernah diatur. Buat password baru untuk mengunci akses jabatan ini.'
                        : 'Masukkan password untuk membuka akses jabatan.'}
                  </p>
                </div>
              </div>
              {!pendingSetupSession && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProtectedRole(null);
                    setError('');
                  }}
                  className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {pendingSetupSession ? (
              <div className="p-5 space-y-4">
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="text-xs font-semibold text-emerald-950">
                    Password berhasil disimpan! Berikut Kode Pemulihan Anda:
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-white border border-emerald-300 rounded-lg px-3 py-2">
                    <span className="font-mono text-sm font-bold tracking-wider text-slate-900 select-all">
                      {pendingSetupSession.recoveryCode}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(pendingSetupSession.recoveryCode || '', setCopiedSetupCode)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedSetupCode ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                  <p className="text-[11px] text-emerald-900 leading-relaxed">
                    Simpan kode ini dengan aman. Kode hanya ditampilkan sekali dan dapat digunakan pada menu{' '}
                    <strong>Lupa Password</strong>.
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onAuthenticated(pendingSetupSession)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Saya Sudah Simpan, Masuk ke Sistem
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleProtectedSubmit(e)} className="p-5 space-y-4">
                {error && (
                  <div className="px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {activeProtectedNeedsSetup ? 'Password Baru (min. 6 karakter)' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password..."
                      autoFocus
                      required
                      className="w-full pl-3 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                      aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {activeProtectedNeedsSetup && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ulangi Password Baru
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ketik ulang password..."
                      required
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  {!activeProtectedNeedsSetup && !activeProtectedViaEnv ? (
                    <button
                      type="button"
                      onClick={() => openForgotModal(selectedProtectedRole)}
                      className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline underline-offset-2"
                    >
                      Lupa password?
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProtectedRole(null);
                        setError('');
                      }}
                      className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={Boolean(loadingRole)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 disabled:opacity-60"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {loadingRole
                        ? 'Memverifikasi...'
                        : activeProtectedNeedsSetup
                          ? 'Simpan & Masuk'
                          : 'Masuk'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Lupa Password (Admin Gudang & Kepala Gudang) */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 bg-[#0F3D24] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold">Lupa Password Akun Jabatan</h3>
                  <p className="text-[11px] text-emerald-200">
                    Reset password Admin Gudang, Wakil Kepala, atau Kepala Gudang secara terverifikasi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="p-1 rounded text-emerald-200 hover:bg-emerald-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleForgotSubmit(e)} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih Akun yang Lupa Password
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                  {(['ADMIN', 'WAKIL_KEPALA', 'KEPALA_GUDANG'] as ProtectedRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        setForgotRole(role);
                        setForgotMethod('recovery_code');
                        setForgotError('');
                        setForgotSuccess('');
                        setRotatedRecoveryCode('');
                      }}
                      className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors ${
                        forgotRole === role
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {ROLE_DEFINITIONS[role].label}
                    </button>
                  ))}
                </div>
              </div>

              {forgotRole !== 'KEPALA_GUDANG' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Metode Verifikasi Reset {ROLE_DEFINITIONS[forgotRole].label}
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMethod('recovery_code');
                        setVerificationCode('');
                        setForgotError('');
                      }}
                      className={`py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                        forgotMethod === 'recovery_code'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Kode Pemulihan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMethod('kepala_gudang_auth');
                        setVerificationCode('');
                        setForgotError('');
                      }}
                      className={`py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors ${
                        forgotMethod === 'kepala_gudang_auth'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Otorisasi Kepala Gudang
                    </button>
                  </div>
                </div>
              )}

              {forgotRoleStatus?.viaEnv ? (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                  Password <strong>{ROLE_DEFINITIONS[forgotRole].label}</strong> dikelola melalui{' '}
                  <strong>Secrets lingkungan server</strong>. Perbarui langsung melalui pengaturan Secrets{' '}
                  (<span className="font-mono font-semibold">
                    {forgotRole === 'KEPALA_GUDANG'
                      ? 'KEPALA_GUDANG_PASSWORD'
                      : forgotRole === 'WAKIL_KEPALA'
                        ? 'WAKIL_KEPALA_PASSWORD'
                        : 'ADMIN_PASSWORD'}
                  </span>
                  ).
                </div>
              ) : forgotRoleStatus?.needsSetup ? (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
                  Akun <strong>{ROLE_DEFINITIONS[forgotRole].label}</strong> belum memiliki password awal. Tutup jendela ini dan klik langsung kartu{' '}
                  <strong>{ROLE_DEFINITIONS[forgotRole].label}</strong> untuk membuat password baru.
                </div>
              ) : (
                <>
                  {forgotError && (
                    <div className="px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                      {forgotError}
                    </div>
                  )}

                  {forgotSuccess && (
                    <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-2">
                      <div className="flex items-start gap-2 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{forgotSuccess}</span>
                      </div>
                      {rotatedRecoveryCode && (
                        <div className="pt-2 border-t border-emerald-200 space-y-1.5">
                          <div className="font-semibold text-emerald-950">
                            Kode Pemulihan Baru (Simpan!):
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white border border-emerald-300 rounded-lg px-3 py-2">
                            <span className="font-mono text-xs font-bold text-slate-900 select-all">
                              {rotatedRecoveryCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => void copyText(rotatedRecoveryCode, setCopiedRotatedCode)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedRotatedCode ? 'Tersalin' : 'Salin'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!forgotSuccess && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {forgotRole !== 'KEPALA_GUDANG' && forgotMethod === 'kepala_gudang_auth'
                            ? 'Password Kepala Gudang'
                            : 'Kode Pemulihan (contoh: WMS-XXXX-XXXX-XXXX)'}
                        </label>
                        <input
                          type={
                            forgotRole !== 'KEPALA_GUDANG' && forgotMethod === 'kepala_gudang_auth'
                              ? 'password'
                              : 'text'
                          }
                          value={verificationCode}
                          onChange={(e) => setVerificationCode(e.target.value)}
                          placeholder={
                            forgotRole !== 'KEPALA_GUDANG' && forgotMethod === 'kepala_gudang_auth'
                              ? 'Masukkan password Kepala Gudang...'
                              : 'Masukkan Kode Pemulihan...'
                          }
                          required
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:border-emerald-700"
                        />
                        {forgotRoleStatus && !forgotRoleStatus.hasRecoveryCode && forgotMethod === 'recovery_code' && (
                          <p className="text-[11px] text-amber-800 mt-1">
                            {forgotRole !== 'KEPALA_GUDANG'
                              ? 'Kode pemulihan belum dibuat. Gunakan tab "Otorisasi Kepala Gudang" di atas.'
                              : 'Kode pemulihan belum dibuat. Atur WMS_RECOVERY_CODE di Secrets server (atau jalankan resetPasswordJabatan di Apps Script).'}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Password Baru (min. 6 karakter)
                        </label>
                        <div className="relative">
                          <input
                            type={forgotShowPassword ? 'text' : 'password'}
                            value={forgotNewPassword}
                            onChange={(e) => setForgotNewPassword(e.target.value)}
                            placeholder="Masukkan password baru..."
                            required
                            minLength={6}
                            className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                          />
                          <button
                            type="button"
                            onClick={() => setForgotShowPassword((p) => !p)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                            aria-label={forgotShowPassword ? 'Sembunyikan password' : 'Lihat password'}
                          >
                            {forgotShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Konfirmasi Password Baru
                        </label>
                        <input
                          type={forgotShowPassword ? 'text' : 'password'}
                          value={forgotConfirmPassword}
                          onChange={(e) => setForgotConfirmPassword(e.target.value)}
                          placeholder="Ketik ulang password baru..."
                          required
                          minLength={6}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  {forgotSuccess ? 'Tutup & Login' : 'Batal'}
                </button>
                {!forgotSuccess && !forgotRoleStatus?.viaEnv && !forgotRoleStatus?.needsSetup && (
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#0F3D24] hover:bg-emerald-900 text-amber-300 disabled:opacity-60"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {forgotLoading ? 'Mereset...' : 'Reset Password'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
