import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MessageSquareText, Send } from 'lucide-react';
import { publicApi } from '../../api/public.js';
import { getErrorMessage, getFieldErrors } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, Card, Input, PageHeader, Textarea } from '../../components/ui.jsx';

const schema = z.object({
  username: z.string().max(100).optional(),
  email: z.union([z.literal(''), z.string().email('Enter a valid email')]).optional(),
  message: z.string().min(5, 'Tell us a little more').max(2000, 'Message is too long'),
});

export function Feedback() {
  const { user } = useAuth();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      username: user?.username || '',
      email: user?.email || '',
      message: '',
    },
  });

  const onSubmit = async (values) => {
    try {
      await publicApi.feedback(values);
      toast.success('Thank you. Your feedback has been sent to the team.');
      reset({ username: values.username, email: values.email, message: '' });
    } catch (error) {
      const fields = getFieldErrors(error);
      Object.entries(fields).forEach(([field, message]) => setError(field, { message }));
      toast.error(getErrorMessage(error, 'Could not send feedback'));
    }
  };

  return (
    <div className="relative mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Feedback"
        title="Tell us what to improve"
        description="Bug reports, feature ideas and general feedback all land in the same inbox. We read every message."
      />
      <Card variant="elevated">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Name or username"
              placeholder="Optional"
              {...register('username')}
              error={errors.username?.message}
            />
            <Input
              label="Email"
              type="email"
              placeholder="Optional, for a reply"
              {...register('email')}
              error={errors.email?.message}
            />
          </div>
          <Textarea
            label="Message"
            placeholder="What is on your mind?"
            rows={7}
            {...register('message')}
            error={errors.message?.message}
          />
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <MessageSquareText className="h-3.5 w-3.5" /> Please do not include passwords or codes.
            </p>
            <Button type="submit" loading={isSubmitting}>
              <Send className="h-4 w-4" /> Send feedback
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
