import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { getErrorMessage } from '../../api/client.js';
import { ADMIN_PATH } from '../../config.js';
import { Button, Card, Input } from '../../components/ui.jsx';

export function AdminLogin() {
  const { user, adminLogin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user?.role === 'admin') navigate(ADMIN_PATH, { replace: true });
  }, [user, navigate]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await adminLogin({ email, password });
      toast.success('Admin session started');
      navigate(ADMIN_PATH, { replace: true });
    } catch (loginError) {
      setError(getErrorMessage(loginError, 'Could not sign in'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card variant="elevated">
      <div className="mb-6">
        <div className="mb-4 inline-flex rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h1 className="text-2xl font-bold text-ink">Admin sign in</h1>
        <p className="mt-1 text-sm text-muted">Restricted access. Authorised administrators only.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          label="Admin email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {error ? (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" loading={loading}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-xs text-muted">
        <Link to="/" className="hover:text-ink">
          Back to public site
        </Link>
      </p>
    </Card>
  );
}
