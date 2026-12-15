import { useConfig } from '@/components/ConfigProvider';
import GridTableSwitcher from '@/components/GridTableSwitcher';
import QRCodeModal from '@/components/QRCodeModal';
import { useViewStore } from '@/lib/client/store/view';
import { getFileRequestStatus } from '@/lib/fileRequestTypes';
import { Alert, Button, Group, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import FileRequestModal from './modals/FileRequestModal';
import ViewRequestFilesModal from './modals/ViewRequestFilesModal';
import { type FileRequest, type FileRequestList, getFileRequestPath } from './types';
import { useRequestTime } from './useRequestTime';
import FileRequestGridView from './views/FileRequestGridView';
import FileRequestTableView from './views/FileRequestTableView';

export default function DashboardFileRequests() {
  const { t } = useTranslation(['fileRequests', 'common']);
  const route = useConfig().fileRequests.route;
  const view = useViewStore((state) => state.fileRequests);
  const { data, error, isLoading } = useSWR<FileRequestList>('/api/user/file-requests');

  const [searchParams, setSearchParams] = useSearchParams();
  const preselectedFolderParam = searchParams.get('folder');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FileRequest | null>(null);
  const [viewing, setViewing] = useState<FileRequest | null>(null);
  const [qrRequest, setQrRequest] = useState<FileRequest | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const now = useRequestTime(data ?? []);

  const isModalOpen = modalOpen || !!preselectedFolderParam;

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    if (preselectedFolderParam) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('folder');
          return next;
        },
        { replace: true },
      );
    }
  };

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (request: FileRequest) => {
    setEditing(request);
    setModalOpen(true);
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    const query = searchQuery.trim().toLowerCase();

    return data.filter((request) => {
      const status = getFileRequestStatus(request, now);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!query) return true;

      return (
        request.name.toLowerCase().includes(query) ||
        (request.vanity ?? '').toLowerCase().includes(query) ||
        (request.folderName ?? '').toLowerCase().includes(query)
      );
    });
  }, [data, now, searchQuery, statusFilter]);

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'all';

  return (
    <>
      <ViewRequestFilesModal request={viewing} onClose={() => setViewing(null)} />

      <FileRequestModal
        opened={isModalOpen}
        editing={editing}
        initialFolderId={preselectedFolderParam}
        onClose={closeModal}
      />

      <QRCodeModal
        url={qrRequest ? getFileRequestPath(qrRequest, route) : ''}
        opened={!!qrRequest}
        onClose={() => setQrRequest(null)}
      />

      <Group>
        <Title>{t('title')}</Title>

        <Button
          variant='outline'
          size='compact-sm'
          leftSection={<IconPlus size='1rem' />}
          onClick={openCreate}
        >
          {t('create')}
        </Button>

        <GridTableSwitcher type='fileRequests' />
      </Group>

      {error ? (
        <Alert color='red' title={t('loadError')} my='sm'>
          {error.message}
        </Alert>
      ) : (
        <>
          {(data?.length ?? 0) > 0 && (
            <Group justify='space-between' mt='sm' gap='sm' wrap='wrap'>
              <TextInput
                placeholder={t('searchPlaceholder')}
                leftSection={<IconSearch size='1rem' />}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.currentTarget.value)}
                style={{ flex: '1 1 240px', maxWidth: 360 }}
              />
              <SegmentedControl
                size='xs'
                value={statusFilter}
                onChange={setStatusFilter}
                data={[
                  { value: 'all', label: t('filterAll') },
                  { value: 'open', label: t('status.open') },
                  { value: 'closed', label: t('status.closed') },
                  { value: 'expired', label: t('status.expired') },
                  { value: 'full', label: t('status.full') },
                ]}
              />
            </Group>
          )}

          {hasActiveFilters && !filtered.length && !isLoading ? (
            <Stack align='center' py={40} gap='xs'>
              <Text c='dimmed'>{t('noMatches')}</Text>
              <Button
                variant='subtle'
                size='compact-sm'
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                {t('clearFilters')}
              </Button>
            </Stack>
          ) : view === 'grid' ? (
            <FileRequestGridView
              requests={filtered}
              isLoading={isLoading}
              now={now}
              onEdit={openEdit}
              onViewFiles={setViewing}
              onShowQr={setQrRequest}
            />
          ) : (
            <FileRequestTableView
              requests={filtered}
              isLoading={isLoading}
              now={now}
              onEdit={openEdit}
              onViewFiles={setViewing}
              onShowQr={setQrRequest}
            />
          )}
        </>
      )}
    </>
  );
}
