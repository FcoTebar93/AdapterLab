import type {
  Dataset,
  DatasetPreviewResponse,
  DatasetSchemaType,
  DatasetSplitMode,
  DatasetVersion,
} from '@adapterlab/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import {
  createDataset,
  deleteDataset,
  listDatasetVersions,
  listDatasets,
  previewDatasetVersion,
  tombstoneDatasetVersion,
  uploadDatasetVersion,
} from '../../api/datasets';
import { useProject } from '../../state/project';

export function useDatasetWorkspace() {
  const { selectedId } = useProject();
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [versions, setVersions] = useState<DatasetVersion[]>([]);
  const [preview, setPreview] = useState<DatasetPreviewResponse | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [schemaType, setSchemaType] = useState<DatasetSchemaType>('CONVERSATIONAL');
  const [splitMode, setSplitMode] = useState<DatasetSplitMode>('NONE');
  const [validationRatio, setValidationRatio] = useState('0.1');
  const [seed, setSeed] = useState('42');
  const [trainFile, setTrainFile] = useState<File | null>(null);
  const [validationFile, setValidationFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const [pendingTombstone, setPendingTombstone] = useState<string | null>(null);

  async function refreshDatasets(signal?: AbortSignal) {
    if (!selectedId) {
      setDatasets([]);
      setSelectedDatasetId(null);
      setVersions([]);
      return;
    }
    const items = await listDatasets(selectedId, signal);
    setDatasets(items);
    if (selectedDatasetId && items.some((item) => item.id === selectedDatasetId)) {
      return;
    }
    setSelectedDatasetId(items[0]?.id ?? null);
  }

  async function refreshVersions(datasetId: string, signal?: AbortSignal) {
    const items = await listDatasetVersions(datasetId, signal);
    setVersions(items);
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshDatasets(controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load datasets');
    });
    return () => controller.abort();
  }, [selectedId]);

  useEffect(() => {
    if (!selectedDatasetId) {
      setVersions([]);
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    void refreshVersions(selectedDatasetId, controller.signal).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load versions');
    });
    return () => controller.abort();
  }, [selectedDatasetId]);

  async function onCreateDataset(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const dataset = await createDataset(selectedId, {
        name,
        description: description.trim() ? description.trim() : null,
      });
      setName('');
      setDescription('');
      setSelectedDatasetId(dataset.id);
      setMessage(`Created dataset ${dataset.name}`);
      await refreshDatasets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create dataset');
    } finally {
      setBusy(false);
    }
  }

  async function onUploadVersion(event: FormEvent) {
    event.preventDefault();
    if (!selectedDatasetId || !trainFile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const effectiveSplit: DatasetSplitMode =
        validationFile ? 'EXPLICIT' : splitMode === 'DETERMINISTIC' ? 'DETERMINISTIC' : 'NONE';
      const version = await uploadDatasetVersion(selectedDatasetId, trainFile, {
        schemaType,
        splitMode: effectiveSplit,
        validationRatio:
          effectiveSplit === 'DETERMINISTIC' ? Number(validationRatio) : null,
        seed: effectiveSplit === 'DETERMINISTIC' ? Number(seed) : null,
        validationFile,
      });
      setTrainFile(null);
      setValidationFile(null);
      setMessage(
        version.status === 'READY'
          ? `Version v${version.versionNumber} is READY (${version.rowCount} rows)`
          : `Version v${version.versionNumber} is ${version.status} — see validation report`,
      );
      await refreshVersions(selectedDatasetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  async function onPreview(versionId: string) {
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewDatasetVersion(versionId, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmTombstone() {
    if (!pendingTombstone) return;
    setBusy(true);
    setError(null);
    try {
      await tombstoneDatasetVersion(pendingTombstone);
      setPreview(null);
      setPendingTombstone(null);
      if (selectedDatasetId) {
        await refreshVersions(selectedDatasetId);
      }
      setMessage('Version tombstoned; artifacts removed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not tombstone version');
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmDeleteDataset() {
    if (!pendingDelete) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDataset(pendingDelete.id);
      if (selectedDatasetId === pendingDelete.id) {
        setSelectedDatasetId(null);
      }
      setPendingDelete(null);
      await refreshDatasets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete dataset');
    } finally {
      setBusy(false);
    }
  }

  return {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    versions,
    preview,
    name,
    setName,
    description,
    setDescription,
    schemaType,
    setSchemaType,
    splitMode,
    setSplitMode,
    validationRatio,
    setValidationRatio,
    seed,
    setSeed,
    trainFile,
    setTrainFile,
    validationFile,
    setValidationFile,
    error,
    message,
    busy,
    pendingDelete,
    setPendingDelete,
    pendingTombstone,
    setPendingTombstone,
    onCreateDataset,
    onUploadVersion,
    onPreview,
    onConfirmTombstone,
    onConfirmDeleteDataset,
  };
}
