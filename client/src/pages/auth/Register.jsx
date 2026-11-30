import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { authApi } from '../../api/auth.js';
import { getErrorMessage } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, Card, Input } from '../../components/ui.jsx';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function Register() {
  const { register: registerUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    if (seconds <= 0) return undefined;
    timerRef.current = window.setInterval(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearInterval(timerRef.current);
  }, [seconds]);

  const requestCode = async (event) => {
    event?.preventDefault();
    setError('');
    if (!emailPattern.test(email)) {
      setError('Enter a valid email address');
      return;
    }
    setLoading(true);
    try {
      await authApi.requestRegisterOtp(email);
      setStep(2);
      setSeconds(60);
      toast.success('Verification code sent. Check your inbox.');
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not send the code'));
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit code');
      return;
    }
    setLoading(true);
    try {
      const { data } = await authApi.verifyRegisterOtp(email, otp);
      setRegistrationToken(data.data.registrationToken);
      setStep(3);
    } catch (verifyError) {
      setError(getErrorMessage(verifyError, 'Could not verify the code'));
    } finally {
      setLoading(false);
    }
  };

  const completeRegistration = async (event) => {
    event.preventDefault();
    setError('');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      setError('Username must be 3-20 letters, numbers or underscores');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      await registerUser({ username, email, password, registrationToken });
      toast.success('Account created. Welcome to MultiX 07.');
      navigate('/app', { replace: true });
    } catch (registerError) {
      setError(getErrorMessage(registerError, 'Could not create the account'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card variant="elevated" className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent to-secondary" />
      <div className="mb-6">
        <div className="mb-4 inline-flex rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
          {step === 1 ? <Mail className="h-5 w-5" /> : step === 2 ? <KeyRound className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
        </div>
        <h1 className="text-2xl font-bold text-ink">
          {step === 1 ? 'Create your account' : step === 2 ? 'Verify your email' : 'Finish setup'}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {step === 1
            ? 'We will email you a 6-digit verification code.'
            : step === 2
              ? `Enter the code sent to ${email}.`
              : 'Choose a username and password for your account.'}
        </p>
      </div>

      <div className="mb-6 flex items-center gap-2">
        {[1, 2, 3].map((item) => (
          <div key={item} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                step >= item ? 'bg-accent text-white dark:text-slate-950' : 'bg-elevated text-muted'
              }`}
            >
              {step > item ? <Check className="h-3.5 w-3.5" /> : item}
            </span>
            {item < 3 ? <span className={`h-px flex-1 ${step > item ? 'bg-accent' : 'bg-line'}`} /> : null}
          </div>
        ))}
      </div>

      {error ? (
        <p className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {step === 1 ? (
        <form onSubmit={requestCode} className="space-y-4" noValidate>
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <Button type="submit" className="w-full" loading={loading}>
            Send verification code
          </Button>
        </form>
      ) : null}

      {step === 2 ? (
        <form onSubmit={verifyCode} className="space-y-4" noValidate>
          <Input
            label="6-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            className="text-center text-lg tracking-[0.4em]"
            value={otp}
            onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <Button type="submit" className="w-full" loading={loading}>
            Verify email
          </Button>
          <div className="flex items-center justify-between text-xs text-muted">
            <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setStep(1)}>
              <ArrowLeft className="h-3.5 w-3.5" /> Change email
            </button>
            <button
              type="button"
              disabled={seconds > 0 || loading}
              onClick={requestCode}
              className="font-medium text-accent-strong hover:underline disabled:opacity-50 dark:text-accent"
            >
              {seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
            </button>
          </div>
        </form>
      ) : null}

      {step === 3 ? (
        <form onSubmit={completeRegistration} className="space-y-4" noValidate>
          <Input
            label="Username"
            autoComplete="username"
            placeholder="3-20 characters"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
          />
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Input
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat your password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
          />
          <Button type="submit" className="w-full" loading={loading}>
            Create account
          </Button>
        </form>
      ) : null}

      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-accent-strong hover:underline dark:text-accent">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
