import { useConfig } from '@/components/ConfigProvider';
import RelativeDate from '@/components/RelativeDate';
import { bytes } from '@/lib/bytes';
import { getFileRequestStatus } from '@/lib/fileRequestTypes';
import { ActionIcon, Anchor, Badge, Box, Group, Text, Tooltip } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { IconCopy, IconPencil, IconQrcode } from '@tabler/icons-react';
import { DataTable, DataTableSortStatus } from 'mantine-datatable';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { copyFileRequestUrl } from '../actions';
import FileRequestMenu from '../FileRequestMenu';
import { type FileRequest, getFileRequestPath } from '../types';

export default function FileRequestTableView({
  requests,
  isLoading,
  now,
  onEdit,
  onViewFiles,
  onShowQr,
}: {
  requests: FileRequest[];
  isLoading: boolean;
  now: Date;
  onEdit: (request: FileRequest) => void;
  onViewFiles: (request: FileRequest) => void;
  onShowQr: (request: FileRequest) => void;
}) {
  const { t } = useTranslation(['fileRequests', 'common']);
  const route = useConfig().fileRequests.route;
  const clipboard = useClipboard();

  const [sortStatus, setSortStatus] = useState<DataTableSortStatus<FileRequest>>({
    columnAccessor: 'createdAt',
    direction: 'desc',
  });

  const sorted = useMemo<FileRequest[]>(() => {
    const { columnAccessor, direction } = sortStatus;
    const key = columnAccessor as keyof FileRequest;

    const getSortValue = (request: FileRequest) => {
      if (key === 'enabled') return getFileRequestStatus(request, now);
      if (key === 'vanity') return getFileRequestPath(request, route);
      return request[key] ?? '';
    };

    return [...requests].sort((a, b) => {
      const av = getSortValue(a);
      const bv = getSortValue(b);

      if (av === bv) return 0;
      return direction === 'asc' ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
    });
  }, [requests, sortStatus, now, route]);

  return (
    <Box my='sm'>
      <DataTable
        withTableBorder
        minHeight={200}
        noRecordsText={t('table.noRecords', { ns: 'common' })}
        records={sorted}
        fetching={isLoading}
        onRowClick={({ record }) => {
          if (record.receivedFiles > 0) onViewFiles(record);
        }}
        rowStyle={(record) => ({ cursor: record.receivedFiles > 0 ? 'pointer' : 'default' })}
        columns={[
          {
            accessor: 'name',
            title: t('table.columns.name'),
            sortable: true,
            render: (request) => <Text fw={500}>{request.name}</Text>,
          },
          {
            accessor: 'enabled',
            title: t('table.columns.status'),
            sortable: true,
            render: (request) => {
              const status = getFileRequestStatus(request, now);
              return (
                <Badge size='sm' color={status === 'open' ? 'green' : 'gray'} variant='light'>
                  {t(`status.${status}`)}
                </Badge>
              );
            },
          },
          {
            accessor: 'vanity',
            title: t('table.columns.link'),
            sortable: true,
            render: (request) => {
              const path = getFileRequestPath(request, route);
              return (
                <Anchor
                  href={path}
                  target='_blank'
                  rel='noopener noreferrer'
                  onClick={(e) => e.stopPropagation()}
                >
                  {path}
                </Anchor>
              );
            },
          },
          {
            accessor: 'folderName',
            title: t('destination'),
            sortable: true,
            render: (request) => request.folderName ?? t('form.rootFolder'),
          },
          {
            accessor: 'receivedFiles',
            title: t('receivedFiles'),
            sortable: true,
            render: (request) =>
              request.maxFiles !== null
                ? `${request.receivedFiles} / ${request.maxFiles}`
                : request.receivedFiles,
          },
          {
            accessor: 'receivedBytes',
            title: t('receivedSize'),
            sortable: true,
            render: (request) => {
              const limit = request.closeAtBytes ?? request.maxBytes;
              return limit !== null
                ? `${bytes(request.receivedBytes)} / ${bytes(limit)}`
                : bytes(request.receivedBytes);
            },
          },
          {
            accessor: 'passwordProtected',
            title: t('protection'),
            sortable: true,
            render: (request) => (request.passwordProtected ? t('passwordProtected') : t('linkOnly')),
          },
          {
            accessor: 'createdAt',
            title: t('table.columns.created'),
            sortable: true,
            render: (request) => <RelativeDate date={request.createdAt} />,
          },
          {
            accessor: 'actions',
            title: '',
            textAlign: 'right',
            render: (request) => (
              <Group gap='xs' justify='right' wrap='nowrap' onClick={(e) => e.stopPropagation()}>
                <Tooltip label={t('copy')}>
                  <ActionIcon onClick={() => copyFileRequestUrl(request, route, clipboard)}>
                    <IconCopy size='1rem' />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={t('qrCode')}>
                  <ActionIcon onClick={() => onShowQr(request)}>
                    <IconQrcode size='1rem' />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={t('common:actions.edit')}>
                  <ActionIcon onClick={() => onEdit(request)}>
                    <IconPencil size='1rem' />
                  </ActionIcon>
                </Tooltip>
                <FileRequestMenu
                  request={request}
                  path={getFileRequestPath(request, route)}
                  onViewFiles={onViewFiles}
                />
              </Group>
            ),
          },
        ]}
        sortStatus={sortStatus}
        onSortStatusChange={setSortStatus}
      />
    </Box>
  );
}
