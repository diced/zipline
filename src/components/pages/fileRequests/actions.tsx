import { copyLink } from '@/lib/client/copyLink';
import { fetchApi } from '@/lib/fetchApi';
import i18n from '@/lib/i18n';
import { Text } from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { mutate } from 'swr';
import { type FileRequest, getFileRequestUrl } from './types';

export function mutateFileRequests() {
  return mutate('/api/user/file-requests');
}

export function copyFileRequestUrl(
  request: FileRequest,
  route: string,
  clipboard: ReturnType<typeof useClipboard>,
) {
  const url = getFileRequestUrl(request, route);
  const copiedUrl = request.discordPreviewMode === 'none' ? `<${url}>` : url;
  copyLink(copiedUrl, clipboard, url);
}

export async function toggleFileRequestEnabled(request: FileRequest) {
  const { error } = await fetchApi(`/api/user/file-requests/${request.id}`, 'PATCH', {
    enabled: !request.enabled,
  });

  if (error) {
    notifications.show({
      title: i18n.t('fileRequests:notifications.saveFailed'),
      message: error.error,
      color: 'red',
    });
    return;
  }

  notifications.show({
    message: i18n.t(
      request.enabled ? 'fileRequests:notifications.paused' : 'fileRequests:notifications.resumed',
    ),
    color: 'green',
  });
  await mutateFileRequests();
}

export function deleteFileRequest(request: FileRequest) {
  modals.openConfirmModal({
    title: i18n.t('fileRequests:delete.title', { name: request.name }),
    children: <Text size='sm'>{i18n.t('fileRequests:delete.description')}</Text>,
    confirmProps: { color: 'red' },
    labels: {
      cancel: i18n.t('common:actions.cancel'),
      confirm: i18n.t('fileRequests:delete.confirm'),
    },
    onConfirm: async () => {
      const { error } = await fetchApi(`/api/user/file-requests/${request.id}`, 'DELETE');
      if (error) {
        notifications.show({
          title: i18n.t('fileRequests:notifications.deleteFailed'),
          message: error.error,
          color: 'red',
        });
        return;
      }

      notifications.show({
        message: i18n.t('fileRequests:notifications.deleted'),
        color: 'green',
      });
      await mutateFileRequests();
    },
  });
}
