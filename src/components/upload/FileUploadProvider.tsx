import { useConfig } from '@/components/ConfigProvider';
import { bytes } from '@/lib/bytes';
import {
  defaultEphemeralOptions,
  defaultUploadOptions,
  uploadOptionsState,
  type UploadOptionsStore,
  useUploadOptionsStore,
} from '@/lib/client/store/uploadOptions';
import { uploadFileBatch } from '@/lib/client/upload/files';
import { initialState, useProgress, type UploadProgress } from '@/lib/client/upload/useProgress';
import { fileRequestAccepts } from '@/lib/fileRequestTypes';
import { useClipboard } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createStore, type StoreApi } from 'zustand';

type FileUploadContextType = {
  files: File[];
  requestOptions?: StoreApi<UploadOptionsStore>;
  hideOptions: boolean;
  setFiles: React.Dispatch<React.SetStateAction<File[]>>;
  progress: UploadProgress;
  loading: boolean;
  upload: (files: File[]) => Promise<void>;
};

const FileUploadContext = createContext<FileUploadContextType | null>(null);

export function useFileUpload() {
  const ctx = useContext(FileUploadContext);
  if (!ctx) throw new Error('useFileUpload must be used within a FileUploadProvider');

  return ctx;
}

export default function FileUploadProvider({
  children,
  fileRequest,
  onUploadComplete,
}: {
  children: React.ReactNode;
  fileRequest?: {
    id: string;
    token?: string;
    allowedTypes?: string[];
    allowUploadOptions?: boolean;
    remainingFiles?: number | null;
    remainingBytes?: number | null;
    uploaderName?: string;
    uploaderNote?: string;
  };
  onUploadComplete?: (complete: boolean) => void;
}) {
  const config = useConfig();
  const clipboard = useClipboard();
  const { t } = useTranslation(['upload', 'fileRequests']);
  const [requestOptions] = useState(() => (fileRequest ? createStore(uploadOptionsState) : undefined));
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useProgress();
  const [pendingUploads, setPendingUploads] = useState(0);
  const queue = useRef(Promise.resolve());

  const upload = useCallback(
    (batch: File[]) => {
      if (batch.length === 0) return Promise.resolve();

      if (fileRequest?.allowedTypes?.length) {
        const rejected = batch.filter(
          (file) => !fileRequestAccepts(file.type, file.name, fileRequest.allowedTypes!),
        );
        if (rejected.length > 0) {
          showNotification({
            title: t('notifications.error.title'),
            message: t('fileRequests:public.typeNotAllowed', {
              files: rejected.map((file) => file.name).join(', '),
            }),
            color: 'red',
          });
          return Promise.resolve();
        }
      }

      if (
        fileRequest?.remainingFiles !== null &&
        fileRequest?.remainingFiles !== undefined &&
        batch.length > fileRequest.remainingFiles
      ) {
        showNotification({
          title: t('notifications.error.title'),
          message: t('fileRequests:public.tooManyFiles', {
            count: batch.length,
            remaining: fileRequest.remainingFiles,
          }),
          color: 'red',
        });
        return Promise.resolve();
      }

      if (fileRequest?.remainingBytes !== null && fileRequest?.remainingBytes !== undefined) {
        const batchBytes = batch.reduce((total, file) => total + file.size, 0);
        if (batchBytes > fileRequest.remainingBytes) {
          showNotification({
            title: t('notifications.error.title'),
            message: t('fileRequests:public.tooMuchStorage', {
              size: bytes(batchBytes),
              remaining: bytes(fileRequest.remainingBytes),
            }),
            color: 'red',
          });
          return Promise.resolve();
        }
      }

      const store = requestOptions ?? useUploadOptionsStore;
      const stored = store.getState();
      const lockedOptions = fileRequest?.allowUploadOptions === false;
      const options = lockedOptions ? { ...defaultUploadOptions, addOriginalName: true } : stored.options;
      const ephemeral = lockedOptions ? defaultEphemeralOptions : stored.ephemeral;
      setPendingUploads((count) => count + 1);

      const next = queue.current.then(async () => {
        try {
          const complete = await uploadFileBatch(batch, {
            config,
            options,
            ephemeral,
            fileRequest,
            clipboard,
            setFiles,
            setProgress,
            clearEphemeral: () => {
              const state = store.getState();
              if (state.ephemeral === ephemeral) state.clearEphemeral();
            },
          });
          onUploadComplete?.(complete);
        } catch (error) {
          showNotification({
            title: t('notifications.error.title'),
            message: error instanceof Error ? error.message : t('errors.unknown'),
            color: 'red',
          });
        } finally {
          setProgress(initialState);
          setPendingUploads((count) => count - 1);
        }
      });

      queue.current = next;
      return next;
    },
    [config, clipboard, fileRequest, onUploadComplete, requestOptions, setProgress, t],
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (files.length > 0 || pendingUploads > 0) event.preventDefault();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [files.length, pendingUploads]);

  return (
    <FileUploadContext.Provider
      value={{
        requestOptions,
        hideOptions: fileRequest?.allowUploadOptions === false,
        files,
        setFiles,
        progress,
        loading: pendingUploads > 0,
        upload,
      }}
    >
      {children}
    </FileUploadContext.Provider>
  );
}
