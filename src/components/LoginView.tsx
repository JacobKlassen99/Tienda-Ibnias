import React, { useState } from 'react';
import { Lock, User, Loader2, AlertCircle } from 'lucide-react';
import { login } from '../api';
import { UserRole } from '../types';
import { OFFICIAL_LOGO_URL } from '../utils/brandAssets';

interface LoginViewProps {
  onSuccess: (token: string, role: UserRole) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = username.trim();
    const p = password.trim();

    if (!u || !p) {
      setErrorMessage('Por favor ingrese su usuario y contraseña.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      // Primary authentication attempt with password and username
      let res = await login(p, u);

      // Graceful fallback in case credentials were entered in inverted fields
      if (!res.success && u !== p) {
        const fallbackRes = await login(u, p);
        if (fallbackRes.success) {
          res = fallbackRes;
        }
      }

      if (res.success && res.token && res.role) {
        setUsername('');
        setPassword('');
        onSuccess(res.token, res.role);
      } else {
        setErrorMessage(res.error || 'Usuario o contraseña incorrectos.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error de comunicación con el servidor';
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen glass-canvas flex flex-col justify-center items-center px-4 py-8">
      <div className="w-full max-w-sm">
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center px-2 py-1 mb-2.5 max-w-[260px] mx-auto">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="Tienda Ibnias"
              className="h-14 sm:h-16 w-auto max-w-full object-contain block"
              loading="eager"
              decoding="async"
            />
          </div>
          <h1 className="sr-only">Tienda Ibnias</h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Registro de gastos, compras y bonificaciones
          </p>
        </div>

        {/* Access Card */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xl shadow-slate-900/5 border border-slate-200/90">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Lock className="h-5 w-5 text-wine-700" />
              Acceso al Sistema
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ingrese sus credenciales de acceso para continuar
            </p>
          </div>

          {errorMessage && (
            <div className="mb-5 flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs sm:text-sm animate-shake">
              <AlertCircle className="h-5 w-5 shrink-0 text-red-500 mt-0.5" />
              <div className="flex-1 font-medium">{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Campo Usuario */}
            <div>
              <label
                htmlFor="username-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
              >
                Usuario
              </label>
              <div className="relative">
                <input
                  id="username-input"
                  name="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Usuario"
                  autoComplete="username"
                  autoFocus
                  disabled={loading}
                  className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3.5 pl-11 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-wine-700 focus:outline-none focus:ring-4 focus:ring-wine-700/15 transition"
                />
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                  <User className="h-5 w-5" />
                </div>
              </div>
            </div>

            {/* Campo Contraseña (oculto en puntos/asteriscos) */}
            <div>
              <label
                htmlFor="password-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="password-input"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  disabled={loading}
                  className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3.5 pl-11 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-wine-700 focus:outline-none focus:ring-4 focus:ring-wine-700/15 transition tracking-widest"
                />
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                  <Lock className="h-5 w-5" />
                </div>
              </div>
            </div>

            {/* Botón Ingresar */}
            <div className="pt-2">
              <button
                id="btn-ingresar"
                type="submit"
                disabled={loading}
                className="w-full h-14 rounded-2xl bg-wine-700 hover:bg-wine-600 active:bg-wine-800 text-white font-bold text-base sm:text-lg shadow-lg shadow-wine-700/30 transition flex items-center justify-center gap-2 active:scale-[0.99] touch-manipulation disabled:opacity-70 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span>Verificando...</span>
                  </>
                ) : (
                  <span>Ingresar</span>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="mt-7 text-center text-xs text-slate-400">
          Tienda Ibnias &bull; Google Sheets Cloud
        </div>
      </div>
    </div>
  );
};
