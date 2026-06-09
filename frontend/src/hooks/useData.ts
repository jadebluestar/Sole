/**
 * Sole Frontend — Custom React Query Hooks
 * Handles all data fetching with caching and refetching
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { PatientAPI, ScanAPI, CheckinAPI, ChatAPI, CaregiverAPI, AlertAPI } from '@/lib/api';
import type { Patient, ScanResult, CheckinRecord, Caregiver, AlertRecord } from '@/lib/mockData';

// ─── Query Keys ─────────────────────────────────────────────────────────────

const queryKeys = {
  patient: (id: string) => ['patient', id],
  patientSummary: (id: string) => ['patient', id, 'summary'],
  scanHistory: (id: string, days?: number) => ['patient', id, 'scans', days || 30],
  checkinHistory: (id: string, days?: number) => ['patient', id, 'checkins', days || 30],
  caregivers: (id: string) => ['patient', id, 'caregivers'],
  alerts: (id: string) => ['patient', id, 'alerts'],
};

// ─── Patient Hooks ──────────────────────────────────────────────────────────

export function usePatient(patientId: string) {
  return useQuery({
    queryKey: queryKeys.patient(patientId),
    queryFn: () => PatientAPI.get(patientId),
    enabled: !!patientId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function usePatientSummary(patientId: string) {
  return useQuery({
    queryKey: queryKeys.patientSummary(patientId),
    queryFn: () => PatientAPI.getSummary(patientId),
    enabled: !!patientId,
    staleTime: 2 * 60 * 1000, // 2 minutes
  });
}

// ─── Scan Hooks ─────────────────────────────────────────────────────────────

export function useScanHistory(patientId: string | null, days: number = 30) {
  return useQuery({
    queryKey: queryKeys.scanHistory(patientId || 'demo', days),
    queryFn: () => ScanAPI.getHistory(patientId || 'demo', days),
    enabled: !!patientId,
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useUploadScan() {
  const queryClient = useQueryClient();
  const { patient } = useAuth();

  return useMutation({
    mutationFn: (imageBase64: string) =>
      ScanAPI.upload({
        patient_id: patient?.id || 'demo',
        image: imageBase64,
      }),
    onSuccess: () => {
      // Invalidate related queries
      if (patient?.id) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.scanHistory(patient.id),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.patientSummary(patient.id),
        });
      }
    },
  });
}

// ─── Check-in Hooks ──────────────────────────────────────────────────────────

export function useCheckinHistory(patientId: string | null, days: number = 30) {
  return useQuery({
    queryKey: queryKeys.checkinHistory(patientId || 'demo', days),
    queryFn: () => CheckinAPI.getHistory(patientId || 'demo', days),
    enabled: !!patientId,
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useSaveCheckin() {
  const queryClient = useQueryClient();
  const { patient } = useAuth();

  return useMutation({
    mutationFn: (data: Partial<CheckinRecord>) =>
      CheckinAPI.save({
        patient_id: patient?.id || 'demo',
        ...data,
      }),
    onSuccess: () => {
      // Invalidate related queries
      if (patient?.id) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.checkinHistory(patient.id),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.patientSummary(patient.id),
        });
      }
    },
  });
}

// ─── Caregiver Hooks ────────────────────────────────────────────────────────

export function useCaregivers(patientId: string | null) {
  return useQuery({
    queryKey: queryKeys.caregivers(patientId || 'demo'),
    queryFn: () => CaregiverAPI.list(patientId || 'demo'),
    enabled: !!patientId,
    staleTime: 10 * 60 * 1000, // 10 minutes
  });
}

export function useAddCaregiver() {
  const queryClient = useQueryClient();
  const { patient } = useAuth();

  return useMutation({
    mutationFn: (data: Omit<Caregiver, 'id' | 'patient_id' | 'last_alerted'>) =>
      CaregiverAPI.add({
        patient_id: patient?.id || 'demo',
        ...data,
      }),
    onSuccess: () => {
      if (patient?.id) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.caregivers(patient.id),
        });
      }
    },
  });
}

// ─── Alert Hooks ────────────────────────────────────────────────────────────

export function useAlerts(patientId: string | null) {
  return useQuery({
    queryKey: queryKeys.alerts(patientId || 'demo'),
    queryFn: () => AlertAPI.getHistory(patientId || 'demo'),
    enabled: !!patientId,
    staleTime: 30 * 1000, // 30 seconds
  });
}

// ─── Chat Hooks ──────────────────────────────────────────────────────────────

export function useChat() {
  const { patient } = useAuth();

  return useMutation({
    mutationFn: (message: string) =>
      ChatAPI.send(patient?.id || 'demo', message),
  });
}
