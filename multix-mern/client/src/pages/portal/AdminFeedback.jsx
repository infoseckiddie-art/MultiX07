import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquareText, Search, Trash2 } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Pagination, Select, Skeleton } from '../../components/ui.jsx';
import { ConfirmDialog } from '../../components/Modal.jsx';
import { formatDateTime } from '../../utils/format.js';

function feedbackStatusOf(item) {
  if (item.status === 'new' || item.status === 'read') return item.status;
  return item.isRead === true ? 'read' : 'new';
}

export function AdminFeedback() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [confirm, setConfirm] = useState(null);

  const query = useQuery({
    queryKey: ['admin', 'feedback', page, status, search],
    queryFn: async () => {
      const params = { page, limit: 20, search };
      if (status && status !== 'all') params.status = status;
      return (await adminApi.feedback(params)).data;
    },
  });

  const setReadState = useMutation({
    mutationFn: ({ id, status }) => adminApi.updateFeedback(id, { status }),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'feedback'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success(variables.status === 'read' ? 'Marked as read' : 'Marked as unread');
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteFeedback(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'feedback'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success('Feedback deleted');
      setConfirm(null);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const items = query.data?.data || [];
  const meta = query.data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="Inbox"
        title="Feedback"
        description="Read, triage and remove messages submitted from the public feedback form."
      />

      <Card variant="elevated" className="mb-5">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          <div className="flex-1">
            <Input label="Search" placeholder="Name, email or message" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </div>
          <div className="sm:w-44">
            <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option>
              <option value="new">New</option>
              <option value="read">Read</option>
            </Select>
          </div>
          <Button type="submit"><Search className="h-4 w-4" /> Filter</Button>
        </form>
      </Card>

      {query.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="space-y-3">
            {items.map((item) => {
              const itemStatus = feedbackStatusOf(item);
              return (
                <Card key={item._id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <MessageSquareText className="h-4 w-4 text-muted" />
                        <p className="text-sm font-semibold text-ink">{item.username || 'Guest'}</p>
                        <Badge tone={itemStatus === 'new' ? 'warning' : 'default'}>{itemStatus}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {item.email || 'No email'} · {formatDateTime(item.createdAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {itemStatus === 'new' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReadState.mutate({ id: item._id, status: 'read' })}
                          disabled={setReadState.isPending}
                        >
                          <Check className="h-3.5 w-3.5" /> Mark read
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReadState.mutate({ id: item._id, status: 'new' })}
                          disabled={setReadState.isPending}
                        >
                          <Check className="h-3.5 w-3.5" /> Mark unread
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setConfirm(item)}>
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted">{item.message}</p>
                </Card>
              );
            })}
            {items.length === 0 ? (
              <Card variant="elevated"><p className="text-sm text-muted">No feedback matches this filter.</p></Card>
            ) : null}
          </div>
          <Pagination meta={meta} onPage={setPage} />
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete feedback?"
        message="This message will be permanently removed."
        loading={remove.isPending}
      />
    </div>
  );
}
