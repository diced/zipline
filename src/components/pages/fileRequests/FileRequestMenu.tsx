import { ActionIcon, Menu } from '@mantine/core';
import {
  IconDots,
  IconExternalLink,
  IconFiles,
  IconFileZip,
  IconPlayerPause,
  IconPlayerPlay,
  IconTrashFilled,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { deleteFileRequest, toggleFileRequestEnabled } from './actions';
import type { FileRequest } from './types';

export default function FileRequestMenu({
  request,
  path,
  onViewFiles,
  children,
}: {
  request: FileRequest;
  path: string;
  onViewFiles: (request: FileRequest) => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation(['fileRequests', 'common', 'files']);

  return (
    <Menu withinPortal position='bottom-end' shadow='sm'>
      <Menu.Target>
        <ActionIcon
          variant={children ? 'transparent' : undefined}
          aria-label={t('files:page.moreActions')}
          onClick={(e) => e.stopPropagation()}
        >
          <IconDots size='1rem' />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
        {request.receivedFiles > 0 && (
          <>
            <Menu.Item leftSection={<IconFiles size='1rem' />} onClick={() => onViewFiles(request)}>
              {t('menu.viewFiles')}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconFileZip size='1rem' />}
              component='a'
              href={`/api/user/file-requests/${request.id}/export`}
              target='_blank'
            >
              {t('downloadZip')}
            </Menu.Item>
          </>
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
        {children}
        <Menu.Item
          leftSection={request.enabled ? <IconPlayerPause size='1rem' /> : <IconPlayerPlay size='1rem' />}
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
  );
}
