import { useConfig } from '@/components/ConfigProvider';
import RelativeDate from '@/components/RelativeDate';
import { bytes } from '@/lib/bytes';
import { getFileRequestStatus } from '@/lib/fileRequestTypes';
import { Anchor, Badge, Card, Group, Menu, Stack, Text } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { IconCopy, IconPencil, IconQrcode } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { copyFileRequestUrl } from './actions';
import FileRequestMenu from './FileRequestMenu';
import { type FileRequest, getFileRequestPath } from './types';

export default function FileRequestCard({
  request,
  now,
  onEdit,
  onViewFiles,
  onShowQr,
}: {
  request: FileRequest;
  now: Date;
  onEdit: (request: FileRequest) => void;
  onViewFiles: (request: FileRequest) => void;
  onShowQr: (request: FileRequest) => void;
}) {
  const { t } = useTranslation(['fileRequests', 'common']);
  const route = useConfig().fileRequests.route;
  const clipboard = useClipboard();

  const status = getFileRequestStatus(request, now);
  const path = getFileRequestPath(request, route);
  const canViewFiles = request.receivedFiles > 0;
  const limit = request.closeAtBytes ?? request.maxBytes;

  return (
    <Card withBorder shadow='sm' style={{ cursor: canViewFiles ? 'pointer' : 'default' }}>
      <Card.Section
        withBorder
        inheritPadding
        py='xs'
        onClick={() => {
          if (canViewFiles) onViewFiles(request);
        }}
      >
        <Group justify='space-between' wrap='nowrap' gap='xs'>
          <Group gap='xs' wrap='nowrap' style={{ minWidth: 0 }}>
            <Anchor
              href={path}
              target='_blank'
              rel='noopener noreferrer'
              fw={400}
              truncate
              onClick={(e) => e.stopPropagation()}
            >
              {request.name}
            </Anchor>
            <Badge
              size='xs'
              color={status === 'open' ? 'green' : 'gray'}
              variant='light'
              style={{ flexShrink: 0 }}
            >
              {t(`status.${status}`)}
            </Badge>
          </Group>

          <FileRequestMenu request={request} path={path} onViewFiles={onViewFiles}>
            <Menu.Item
              leftSection={<IconCopy size='1rem' />}
              onClick={() => copyFileRequestUrl(request, route, clipboard)}
            >
              {t('copy')}
            </Menu.Item>
            <Menu.Item leftSection={<IconQrcode size='1rem' />} onClick={() => onShowQr(request)}>
              {t('qrCode')}
            </Menu.Item>
            <Menu.Item leftSection={<IconPencil size='1rem' />} onClick={() => onEdit(request)}>
              {t('common:actions.edit')}
            </Menu.Item>
          </FileRequestMenu>
        </Group>
      </Card.Section>

      <Card.Section
        inheritPadding
        py='xs'
        onClick={() => {
          if (canViewFiles) onViewFiles(request);
        }}
      >
        <Stack gap={1}>
          <Text size='xs' c='dimmed'>
            <b>{t('receivedFiles')}:</b> {request.receivedFiles}
            {request.maxFiles !== null ? ` / ${request.maxFiles}` : ''}
          </Text>
          <Text size='xs' c='dimmed'>
            <b>{t('receivedSize')}:</b> {bytes(request.receivedBytes)}
            {limit !== null ? ` / ${bytes(limit)}` : ''}
          </Text>
          <Text size='xs' c='dimmed'>
            <b>{t('destination')}:</b> {request.folderName ?? t('form.rootFolder')}
          </Text>
          <Text size='xs' c='dimmed'>
            <b>{t('protection')}:</b> {request.passwordProtected ? t('passwordProtected') : t('linkOnly')}
          </Text>
          <Text size='xs' c='dimmed'>
            <b>{t('card.created')}:</b> <RelativeDate date={request.createdAt} />
          </Text>
        </Stack>
      </Card.Section>
    </Card>
  );
}
