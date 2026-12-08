import { useConfig } from '@/components/ConfigProvider';
import RelativeDate from '@/components/RelativeDate';
import { bytes } from '@/lib/bytes';
import { ActionIcon, Anchor, Badge, Box, Group, Menu, Text, Tooltip } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import {
  IconCopy,
  IconDots,
  IconExternalLink,
  IconFiles,
  IconFileZip,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconQrcode,
  IconTrashFilled,
} from '@tabler/icons-react';
import { DataTable, DataTableSortStatus } from 'mantine-datatable';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { copyFileRequestUrl, deleteFileRequest, toggleFileRequestEnabled } from '../actions';
import { type FileRequest, getFileRequestPath, getFileRequestStatus } from '../types';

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
              const limit =
                request.maxBytes && request.closeAtBytes
                  ? Math.min(request.maxBytes, request.closeAtBytes)
                  : (request.maxBytes ?? request.closeAtBytes);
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
            render: (request) => {
              const path = getFileRequestPath(request, route);
              const canViewFiles = request.receivedFiles > 0;

              return (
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
                  <Menu withinPortal position='bottom-end' shadow='sm'>
                    <Menu.Target>
                      <ActionIcon>
                        <IconDots size='1rem' />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      {canViewFiles && (
                        <Menu.Item
                          leftSection={<IconFiles size='1rem' />}
                          onClick={() => onViewFiles(request)}
                        >
                          {t('menu.viewFiles')}
                        </Menu.Item>
                      )}
                      {canViewFiles && (
                        <Menu.Item
                          leftSection={<IconFileZip size='1rem' />}
                          component='a'
                          href={`/api/file-request/${request.id}/export`}
                          target='_blank'
                        >
                          {t('downloadZip')}
                        </Menu.Item>
                      )}
                      <Menu.Item
                        leftSection={<IconExternalLink size='1rem' />}
                        component='a'
                        href={path}
                        target='_blank'
                        rel='noopener noreferrer'
                      >
                        {t('openLink')}
                      </Menu.Item>
                      <Menu.Item
                        leftSection={
                          request.enabled ? <IconPlayerPause size='1rem' /> : <IconPlayerPlay size='1rem' />
                        }
                        onClick={() => void toggleFileRequestEnabled(request)}
                      >
                        {t(request.enabled ? 'pause' : 'resume')}
                      </Menu.Item>
                      <Menu.Item
                        leftSection={<IconTrashFilled size='1rem' />}
                        color='red'
                        onClick={() => deleteFileRequest(request)}
                      >
                        {t('common:actions.delete')}
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
              );
            },
          },
        ]}
        sortStatus={sortStatus}
        onSortStatusChange={setSortStatus}
      />
    </Box>
  );
}
