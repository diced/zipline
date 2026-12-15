import Asciinema from '@/components/render/Asciinema';
import Pdf from '@/components/render/Pdf';
import Render from '@/components/render/Render';
import { renderMode } from '@/components/render/renderMode';
import { useSettingsStore } from '@/lib/client/store/settings';
import type { FilePreview } from '@/lib/db/models/file';
import {
  Box,
  Center,
  Loader,
  LoadingOverlay,
  Image as MantineImage,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import type { Icon } from '@tabler/icons-react';
import { IconPlayerPlay, IconShieldLockFilled } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import fileIcon from '../fileIcon';
import FileZoomModal from './FileZoomModal';
import FullscreenFrame from './FullscreenFrame';
import useFileContents from './useFileContent';
import useFileUrls, { isDbFile } from './useFileUrls';

export function Placeholder({ text, Icon, ...props }: { text: string; Icon: Icon; onClick?: () => void }) {
  return (
    <Center py='xs' style={{ height: '100%', width: '100%', cursor: 'pointer' }} {...props}>
      <Stack align='center'>
        <Icon size='4rem' stroke={2} style={{ filter: 'drop-shadow(0 0 10px rgba(0, 0, 0, 0.9))' }} />
        <Text size='md' ta='center'>
          {text}
        </Text>
      </Stack>
    </Center>
  );
}

function FullscreenSizedMedia({
  children,
  onBackdropClick,
}: {
  children: React.ReactNode;
  onBackdropClick?: () => void;
}) {
  return (
    <Box
      onClick={(event) => {
        if (event.target === event.currentTarget) onBackdropClick?.();
      }}
      style={{
        flex: 1,
        alignSelf: 'stretch',
        minHeight: 0,
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </Box>
  );
}

export default function DashboardFileType({
  file,
  disablePreview,
  show,
  token,
  code,
  allowZoom,
  fullscreen,
  unframed,
  scrollParent,
  onFullscreenBackdropClick,
}: {
  file: FilePreview | File;
  disablePreview?: boolean;
  show?: boolean;
  token?: string | null;
  code?: boolean;
  allowZoom?: boolean;
  fullscreen?: boolean;
  unframed?: boolean;
  scrollParent?: HTMLElement | null;
  onFullscreenBackdropClick?: () => void;
}) {
  const { t } = useTranslation('file');
  const disableMediaPreview = useSettingsStore((state) => state.settings.disableMediaPreview);
  const mediaAutoMuted = useSettingsStore((state) => state.settings.mediaAutoMuted);

  const { fileUrl, thumbnailUrl, viewUrl } = useFileUrls({ file, token });
  const db = isDbFile(file) ? file : null;

  const extension = file.name.split('.').pop() || '';
  const renderIn = renderMode(extension);
  const type = code ? 'text' : file.type.split('/')[0];

  const fileContent = useFileContents({ enabled: type === 'text' && !!show && !db?.password, file, fileUrl });
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    if (zoomOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'auto';
    }

    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [zoomOpen]);

  if ((disableMediaPreview || disablePreview) && !show) {
    return <Placeholder text={t('preview.clickToView', { name: file.name })} Icon={fileIcon(file.type)} />;
  }

  if (db?.password === true && !show) {
    return (
      <Placeholder
        text={t('preview.clickToViewProtected', { name: file.name })}
        Icon={IconShieldLockFilled}
      />
    );
  }

  if (db?.password === true && show) {
    return (
      <Paper withBorder p='xs' style={{ cursor: 'pointer' }}>
        <Placeholder
          text={t('preview.clickToViewProtected', { name: file.name })}
          Icon={IconShieldLockFilled}
          onClick={() => window.open(viewUrl!)}
        />
      </Paper>
    );
  }

  const isAsciicast = file.type === 'application/x-asciicast' || file.name.endsWith('.cast');

  if (type === 'video') {
    if (!fileUrl) return <Loader />;

    if (!show) {
      if (thumbnailUrl) {
        return (
          <Box pos='relative'>
            <MantineImage src={thumbnailUrl} alt={file.name || t('preview.videoThumbnailAlt')} />
            <Center pos='absolute' inset={0}>
              <IconPlayerPlay
                size='4rem'
                stroke={3}
                style={{ filter: 'drop-shadow(0 0 10px rgba(0, 0, 0, 0.9))' }}
              />
            </Center>
          </Box>
        );
      }

      return (
        <Placeholder text={t('preview.clickToPlayVideo', { name: file.name })} Icon={fileIcon(file.type)} />
      );
    }

    const video = (
      <video
        width={fullscreen ? undefined : '100%'}
        autoPlay
        muted={mediaAutoMuted}
        controls
        src={fileUrl}
        style={{
          cursor: 'pointer',
          objectFit: 'contain',
          ...(fullscreen
            ? { maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto' }
            : { maxWidth: '85vw', maxHeight: '85vh', width: '100%' }),
        }}
      />
    );

    return fullscreen ? (
      <FullscreenSizedMedia onBackdropClick={onFullscreenBackdropClick}>{video}</FullscreenSizedMedia>
    ) : (
      video
    );
  }

  if (type === 'image') {
    if (!fileUrl) return <Loader />;

    if (!show) {
      return <MantineImage fit='contain' mah={400} src={fileUrl} alt={file.name || t('preview.imageAlt')} />;
    }

    const image = (
      <MantineImage
        src={fileUrl}
        alt={file.name || t('preview.imageAlt')}
        fit='contain'
        style={{
          cursor: allowZoom ? 'zoom-in' : 'default',
          objectFit: 'contain',
          display: 'block',
          ...(fullscreen
            ? { maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto' }
            : { maxWidth: '70vw', maxHeight: '70vw' }),
        }}
        onClick={() => allowZoom && setZoomOpen(true)}
      />
    );

    return (
      <>
        {fullscreen ? (
          <FullscreenSizedMedia onBackdropClick={onFullscreenBackdropClick}>{image}</FullscreenSizedMedia>
        ) : (
          <Center>{image}</Center>
        )}
        {allowZoom && zoomOpen && (
          <FileZoomModal setOpen={setZoomOpen}>
            <MantineImage
              src={fileUrl}
              alt={file.name || t('preview.imageAlt')}
              style={{
                maxWidth: '95vw',
                maxHeight: '95vh',
                objectFit: 'contain',
                cursor: 'zoom-out',
                width: 'auto',
              }}
            />
          </FileZoomModal>
        )}
      </>
    );
  }

  if (type === 'audio') {
    if (!fileUrl) return <Loader />;
    return show ? (
      <audio autoPlay muted={mediaAutoMuted} controls style={{ width: '100%' }} src={fileUrl} />
    ) : (
      <Placeholder text={t('preview.clickToPlayAudio', { name: file.name })} Icon={fileIcon(file.type)} />
    );
  }

  if (type === 'text') {
    if (!show)
      return (
        <Placeholder text={t('preview.clickToViewText', { name: file.name })} Icon={fileIcon(file.type)} />
      );

    if (fileContent === undefined) {
      return (
        <LoadingOverlay
          visible
          loaderProps={{
            children: (
              <>
                <Center>
                  <Loader />
                </Center>
                <Text ta='center' mt='xs' c='dimmed'>
                  {t('preview.loading')}
                </Text>
              </>
            ),
          }}
        />
      );
    }

    return (
      <FullscreenFrame fullscreen={fullscreen && !unframed} parent={scrollParent}>
        <Render
          mode={renderIn}
          language={extension}
          code={fileContent}
          noClamp={fullscreen}
          unframed={unframed}
          scrollParent={scrollParent}
        />
      </FullscreenFrame>
    );
  }

  if (isAsciicast) {
    if (!fileUrl) return <Loader />;
    return show ? (
      <FullscreenFrame fullscreen={fullscreen}>
        <Asciinema src={fileUrl} />
      </FullscreenFrame>
    ) : (
      <Placeholder
        text={t('preview.clickToDownloadCast', { name: file.name })}
        Icon={fileIcon('application/x-asciicast')}
      />
    );
  }

  if (file.type === 'application/pdf') {
    if (!fileUrl) return <Loader />;
    return show ? (
      fullscreen ? (
        <Box style={{ height: 'calc(100vh - 7.5rem)', width: 'min(96vw, calc(100vw - 3rem))' }}>
          <Pdf src={fileUrl} />
        </Box>
      ) : (
        <Pdf src={fileUrl} />
      )
    ) : (
      <Placeholder text={t('preview.clickToViewPdf', { name: file.name })} Icon={fileIcon(file.type)} />
    );
  }

  if (!show)
    return <Placeholder text={t('preview.clickToView', { name: file.name })} Icon={fileIcon(file.type)} />;

  return (
    <Paper withBorder p='xs' style={{ cursor: 'pointer' }}>
      <Placeholder
        onClick={() => window.open(fileUrl)}
        text={t('preview.clickToViewInNewTab', { name: file.name })}
        Icon={fileIcon(file.type)}
      />
    </Paper>
  );
}
