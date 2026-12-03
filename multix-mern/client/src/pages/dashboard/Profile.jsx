import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, Mail, ShieldCheck, UserRound, X } from 'lucide-react';
import { userApi } from '../../api/user.js';
import { getErrorMessage } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton } from '../../components/ui.jsx';
import { formatDateTime, relativeTime } from '../../utils/format.js';

export function Profile() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [username, setUsername] = useState(user?.username || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [email, setEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailStep, setEmailStep] = useState('request');
  const [emailOtp, setEmailOtp] = useState('');

  const { data: sessions, isLoading: sessionsLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => (await userApi.sessions()).data.data,
  });

  const profile = useMutation({
    mutationFn: () => userApi.updateProfile({ username }),
    onSuccess: (response) => {
      updateUser(response.data.data.user);
      toast.success('Profile updated');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not update profile')),
  });

  const password = useMutation({
    mutationFn: () =>
      userApi.changePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('Password updated. Other sessions were signed out.');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not update password')),
  });

  const requestEmail = useMutation({
    mutationFn: () => userApi.requestEmailChange({ email, currentPassword: emailPassword }),
    onSuccess: () => {
      setEmailStep('verify');
      toast.success('Verification code sent to the new email');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not send the code')),
  });

  const verifyEmail = useMutation({
    mutationFn: () => userApi.verifyEmailChange({ email, otp: emailOtp }),
    onSuccess: (response) => {
      updateUser(response.data.data.user);
      setEmailStep('request');
      setEmail('');
      setEmailPassword('');
      setEmailOtp('');
      toast.success('Email updated');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not verify the code')),
  });

  const revoke = useMutation({
    mutationFn: (id) => userApi.revokeSession(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast.success('Session revoked');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not revoke session')),
  });

  const submitProfile = (event) => {
    event.preventDefault();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      toast.error('Username must be 3-20 letters, numbers or underscores');
      return;
    }
    profile.mutate();
  };

  const submitPassword = (event) => {
    event.preventDefault();
    if (newPassword.length < 8) return toast.error('New password must be at least 8 characters');
    if (newPassword !== confirmPassword) return toast.error('New passwords do not match');
    password.mutate();
  };

  const submitEmail = (event) => {
    event.preventDefault();
    if (!email) return toast.error('Enter a new email address');
    requestEmail.mutate();
  };

  const submitEmailOtp = (event) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(emailOtp)) return toast.error('Enter the 6-digit code');
    verifyEmail.mutate();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Profile & security"
        description="Update your details, change your password and review active web sessions."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card variant="elevated">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <UserRound className="h-4 w-4 text-accent" /> Profile
          </h2>
          <form onSubmit={submitProfile} className="mt-4 space-y-4">
            <Input
              label="Username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
            />
            <Input label="Email" value={user?.email || ''} disabled />
            <div className="flex items-center gap-2">
              <Badge tone={user?.emailVerified ? 'success' : 'warning'}>
                {user?.emailVerified ? 'Email verified' : 'Email not verified'}
              </Badge>
              <Badge>{user?.role}</Badge>
            </div>
            <Button type="submit" loading={profile.isPending}>
              Save profile
            </Button>
          </form>
        </Card>

        <Card variant="elevated">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <KeyRound className="h-4 w-4 text-accent" /> Change password
          </h2>
          <form onSubmit={submitPassword} className="mt-4 space-y-4">
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <Button type="submit" loading={password.isPending}>
              Update password
            </Button>
          </form>
        </Card>

        <Card variant="elevated" className="lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Mail className="h-4 w-4 text-accent" /> Change email
          </h2>
          <p className="mt-1 text-sm text-muted">
            We will send a 6-digit code to the new address before making the change.
          </p>
          {emailStep === 'request' ? (
            <form onSubmit={submitEmail} className="mt-4 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Input
                label="New email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="new@example.com"
              />
              <Input
                label="Current password"
                type="password"
                value={emailPassword}
                onChange={(event) => setEmailPassword(event.target.value)}
              />
              <Button type="submit" loading={requestEmail.isPending}>
                Send code
              </Button>
            </form>
          ) : (
            <form onSubmit={submitEmailOtp} className="mt-4 flex flex-wrap items-end gap-3">
              <div className="w-full sm:max-w-xs">
                <Input
                  label={`Code sent to ${email}`}
                  inputMode="numeric"
                  maxLength={6}
                  value={emailOtp}
                  onChange={(event) => setEmailOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                />
              </div>
              <Button type="submit" loading={verifyEmail.isPending}>
                Verify & update
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEmailStep('request');
                  setEmailOtp('');
                }}
              >
                Cancel
              </Button>
            </form>
          )}
        </Card>
      </div>

      <Card variant="elevated" className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-accent" /> Active sessions
            </h2>
            <p className="mt-1 text-sm text-muted">Devices currently signed in to your account.</p>
          </div>
        </div>

        {sessionsLoading ? (
          <div className="mt-4 space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {(sessions || []).map((session) => (
              <li key={session.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg bg-elevated p-2 text-muted">
                    <Laptop className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {session.userAgent || 'Unknown device'}
                      {session.current ? <span className="ml-2 text-xs text-success">This device</span> : null}
                    </p>
                    <p className="text-xs text-muted">
                      {session.ip || 'IP unavailable'} · Active {relativeTime(session.lastActiveAt)} · Started{' '}
                      {formatDateTime(session.createdAt)}
                    </p>
                  </div>
                </div>
                {!session.current ? (
                  <Button variant="outline" size="sm" onClick={() => revoke.mutate(session.id)}>
                    <X className="h-3.5 w-3.5" /> Revoke
                  </Button>
                ) : (
                  <Badge tone="success">Current</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
