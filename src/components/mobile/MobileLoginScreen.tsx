import { useEffect, useState, FormEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { employeeLoginApi, getPublicCompanyApi, companyLogoUrl } from '../../lib/api';
import { setToken } from '../../lib/auth';
import { getSavedCompanyCode, saveCompanyCode } from '../../lib/useCompany';

interface MobileLoginScreenProps {
  onLoggedIn: () => void;
}

/** Default app logo (jab tak company code na dala ho ya company ka logo na ho) */
function DefaultLogo() {
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full" aria-hidden="true">
      {/* phone */}
      <rect x="20" y="8" width="24" height="42" rx="4" fill="#20324a" />
      <rect x="23" y="12" width="18" height="30" rx="2" fill="#8fb8c4" />
      <circle cx="32" cy="46" r="1.8" fill="#8fb8c4" />
      {/* hand / fingers */}
      <path d="M12 38c0-3 2-5 5-5h4v15c0 3 2 5 5 5h12c3 0 5-2 5-5V34h5c2 0 3 1 3 3v11c0 8-6 14-14 14H26c-8 0-14-6-14-14V38z" fill="#20324a" opacity=".92" />
      {/* tick marks */}
      <path d="M46 14l3 3 6-6M46 24l3 3 6-6" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MobileLoginScreen({ onLoggedIn }: MobileLoginScreenProps) {
  const [companyCode, setCompanyCode] = useState(getSavedCompanyCode());
  const [brand, setBrand] = useState<{ name: string; logoUrl: string | null } | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Code likhte hi company ka naam aur logo dikha do
  useEffect(() => {
    const code = companyCode.trim().toUpperCase();
    if (code.length < 4) {
      setBrand(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      getPublicCompanyApi(code)
        .then((c) => {
          if (!alive) return;
          setLogoFailed(false);
          setBrand({ name: c.name, logoUrl: c.hasLogo ? companyLogoUrl(code, c.updatedAt) : null });
        })
        .catch(() => alive && setBrand(null));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [companyCode]);

  const companyName = brand?.name || '';
  const logoUrl = brand?.logoUrl && !logoFailed ? brand.logoUrl : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const code = companyCode.trim().toUpperCase();
      const { token, company } = await employeeLoginApi(loginId.trim(), password, code);
      setToken('employee', token);
      saveCompanyCode(company?.code || code); // agli baar code yaad rahe
      onLoggedIn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login nahi ho paaya');
      setLoading(false);
    }
  };

  const inputCls =
    'w-full bg-transparent border-0 border-b border-slate-300 py-2.5 text-[15px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#2158c0] transition-colors';
  const labelCls = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-500';

  return (
    <div className="min-h-screen flex flex-col bg-[#e1ecfb] font-sans antialiased text-slate-800">
      {/* ===== Header: blue + wave ===== */}
      <div className="relative bg-[#2158c0]" style={{ paddingTop: 'max(env(safe-area-inset-top), 28px)' }}>
        <div className="flex items-center gap-4 px-6 pb-24">
          {/* Left: app logo -> company code dalte hi company logo */}
          <div
            className={`shrink-0 w-[88px] h-[88px] rounded-[26px] flex items-center justify-center overflow-hidden shadow-lg transition-colors ${
              logoUrl ? 'bg-white p-2' : 'bg-[#f39a3d] p-3'
            }`}
          >
            {logoUrl ? (
              <img
                key={logoUrl}
                src={logoUrl}
                alt={companyName || 'Company logo'}
                onError={() => setLogoFailed(true)}
                className="w-full h-full object-contain"
              />
            ) : (
              <DefaultLogo />
            )}
          </div>

          {/* Right: title */}
          <div className="text-white leading-none min-w-0">
            <div className="text-[56px] font-light tracking-tight leading-[1]">Smart</div>
            <div className="text-[22px] font-light tracking-wide mt-1">Attendance</div>
            {companyName && (
              <div className="mt-2 text-xs font-semibold text-blue-100 truncate">{companyName}</div>
            )}
          </div>
        </div>

        {/* wave */}
        <svg
          viewBox="0 0 400 120"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 w-full h-[110px] block"
          aria-hidden="true"
        >
          <path d="M0 70 C110 20 230 0 400 10 L400 120 L0 120 Z" fill="#4a5a82" opacity=".75" />
          <path d="M0 90 C120 50 240 20 400 30 L400 120 L0 120 Z" fill="#1d86a8" opacity=".9" />
          <path d="M0 105 C130 85 260 45 400 60 L400 120 L0 120 Z" fill="#e1ecfb" />
        </svg>
      </div>

      {/* ===== Form ===== */}
      <form onSubmit={handleSubmit} className="flex-1 px-7 pt-2 pb-8 w-full max-w-sm mx-auto">
        <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">Employee Login</h1>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          Company Code, Login ID aur password daalo (HR se milta hai)
        </p>

        {errorMsg && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs text-center leading-relaxed">
            {errorMsg}
          </div>
        )}

        <div className="space-y-5">
          <div>
            <label className={labelCls} htmlFor="company-code">Company Code</label>
            <input
              id="company-code"
              type="text"
              value={companyCode}
              onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
              placeholder="HR se milta hai (jaise K7P2QX)"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={12}
              className={`${inputCls} font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal`}
            />
          </div>

          <div>
            <label className={labelCls} htmlFor="login-id">Login ID</label>
            <input
              id="login-id"
              type="text"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="Apni Login ID"
              autoCapitalize="none"
              autoComplete="username"
              required
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls} htmlFor="password">Password</label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
                className={`${inputCls} pr-9`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Password chhupao' : 'Password dikhao'}
                className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-center mt-9">
          <button
            type="submit"
            disabled={loading}
            className="w-56 py-3.5 rounded-full bg-[#2158c0] text-white font-extrabold tracking-wider text-[15px] shadow-lg shadow-blue-900/25 flex items-center justify-center gap-2 transition-transform active:scale-95 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{loading ? 'Jaanch ho rahi hai…' : 'LOGIN'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
