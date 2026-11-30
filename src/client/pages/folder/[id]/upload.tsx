import { type Response } from '@/lib/api/response';
import { data, Params, redirect } from 'react-router-dom';

export async function loader({ params }: { params: Params<string> }) {
  const res = await fetch(`/api/server/folder/${params.id}`);
  if (!res.ok) throw data('Folder not found', { status: 404 });

  const d = (await res.json()) as Response['/api/server/folder/[id]'];
  if (!d.folder?.uploadUrl) throw data('Folder not found', { status: 404 });

  return redirect(d.folder.uploadUrl);
}

export function Component() {
  return null;
}

Component.displayName = 'ViewFolderIdUpload';
