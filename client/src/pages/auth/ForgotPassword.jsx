import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MailQuestion } from 'lucide-react';
import { authApi } from '../../api/auth.js';
import { getErrorMessage } from '../../api/client.js';
import { Button, Card, Input } from '../../components/ui.jsx';

export function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await authApi.forgotPassword(email);
      navigate(`/reset-password?email=${encodeURIComponent(email)}`, { replace: true });
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not request a reset code'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card variant="elevated" className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent to-secondary" />
      <div className="mb-6">
        <div className="mb-4 inline-flex rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
          <MailQuestion className="h-5 w-5" />
        </div>
        <h1 className="text-2xl font-bold text-ink">Reset your password</h1>
        <p className="mt-1 text-sm text-muted">
          Enter your account email and we will send a 6-digit reset code.
        </p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        {error ? (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" loading={loading}>
          Send reset code
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Remembered it?{' '}
        <Link to="/login" className="font-semibold text-accent-strong hover:underline dark:text-accent">
          Back to sign in
        </Link>
      </p>
    </Card>
  );
}
