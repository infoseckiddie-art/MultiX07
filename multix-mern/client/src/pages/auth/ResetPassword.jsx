import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { authApi } from '../../api/auth.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, Card, Input } from '../../components/ui.jsx';

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [email, setEmail] = useState(params.get('email') || '');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) return setError('Enter the 6-digit code');
    if (password.length < 8) return setError('Password must be at least 8 characters');
    if (password !== confirm) return setError('Passwords do not match');
    setLoading(true);
    try {
      const { data } = await authApi.verifyResetOtp(email, otp);
      await authApi.resetPassword({ resetToken: data.data.resetToken, password });
      toast.success('Password updated. Please sign in.');
      navigate('/login', { replace: true });
    } catch (resetError) {
      setError(getErrorMessage(resetError, 'Could not reset your password'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card variant="elevated" className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent to-secondary" />
      <div className="mb-6">
        <div className="mb-4 inline-flex rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
          <KeyRound className="h-5 w-5" />
        </div>
        <h1 className="text-2xl font-bold text-ink">Choose a new password</h1>
        <p className="mt-1 text-sm text-muted">Enter the code from your email and a new password.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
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
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <Input
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          required
        />
        {error ? (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" loading={loading}>
          Update password
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Need a new code?{' '}
        <Link to="/forgot-password" className="font-semibold text-accent-strong hover:underline dark:text-accent">
          Request again
        </Link>
      </p>
    </Card>
  );
}
