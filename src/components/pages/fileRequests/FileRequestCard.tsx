import { useConfig } from '@/components/ConfigProvider';
import RelativeDate from '@/components/RelativeDate';
import { bytes } from '@/lib/bytes';
import { ActionIcon, Anchor, Badge, Card, Group, Menu, Stack, Text } from '@mantine/core';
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
import { useTranslation } from 'react-i18next';
import { copyFileRequestUrl, deleteFileRequest, toggleFileRequestEnabled } from './actions';
import { type FileRequest, getFileRequestPath, getFileRequestStatus } from './types';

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

          <Menu withinPortal position='bottom-end' shadow='sm'>
            <Group gap={2}>
              <Menu.Target>
                <ActionIcon variant='transparent' onClick={(e) => e.stopPropagation()}>
                  <IconDots size='1rem' />
                </ActionIcon>
              </Menu.Target>
            </Group>

            <Menu.Dropdown>
              {canViewFiles && (
                <Menu.Item
                  leftSection={<IconFiles size='1rem' />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onViewFiles(request);
                  }}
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
                  onClick={(e) => e.stopPropagation()}
                >
                  {t('downloadZip')}
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={<IconCopy size='1rem' />}
                onClick={(e) => {
                  e.stopPropagation();
                  copyFileRequestUrl(request, route, clipboard);
                }}
              >
                {t('copy')}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconExternalLink size='1rem' />}
                component='a'
                href={path}
                target='_blank'
                rel='noopener noreferrer'
                onClick={(e) => e.stopPropagation()}
              >
                {t('openLink')}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconQrcode size='1rem' />}
                onClick={(e) => {
                  e.stopPropagation();
                  onShowQr(request);
                }}
              >
                {t('qrCode')}
              </Menu.Item>
              <Menu.Item
                leftSection={
                  request.enabled ? <IconPlayerPause size='1rem' /> : <IconPlayerPlay size='1rem' />
                }
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFileRequestEnabled(request);
                }}
              >
                {t(request.enabled ? 'pause' : 'resume')}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconPencil size='1rem' />}
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(request);
                }}
              >
                {t('common:actions.edit')}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconTrashFilled size='1rem' />}
                color='red'
                onClick={(e) => {
                  e.stopPropagation();
                  deleteFileRequest(request);
                }}
              >
                {t('common:actions.delete')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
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
            {(() => {
              const limit =
                request.maxBytes && request.closeAtBytes
                  ? Math.min(request.maxBytes, request.closeAtBytes)
                  : (request.maxBytes ?? request.closeAtBytes);
              return limit !== null ? ` / ${bytes(limit)}` : '';
            })()}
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
