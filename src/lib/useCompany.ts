import { useEffect, useState } from 'react';
import { getCompanyApi, companyLogoUrl } from './api';
import type { CompanyInfo } from '../types';

let cached: CompanyInfo | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function setCompanyCache(c: CompanyInfo | null) {
  cached = c;
  notify();
}

export function useCompany() {
  const [info, setInfo] = useState<CompanyInfo | null>(cached);
  const [blobLogo, setBlobLogo] = useState<string | null>(null);

  useEffect(() => {
    const h = () => setInfo(cached);
    listeners.add(h);
    if (!cached) {
      getCompanyApi().then((c) => { cached = c; notify(); }).catch(() => {});
    }
    return () => { listeners.delete(h); };
  }, []);

  const rawLogo = info?.hasLogo ? companyLogoUrl(info.code || '', info.updatedAt) : null;

  useEffect(() => {
    setBlobLogo(null);
    if (!rawLogo) return;
    let active = true;
    fetch(rawLogo, { headers: { 'ngrok-skip-browser-warning': 'true' } })
      .then((res) => (res.ok ? res.blob() : Promise.reject()))
      .then((b) => { if (active) setBlobLogo(URL.createObjectURL(b)); })
      .catch(() => { if (active) setBlobLogo(rawLogo); });
    return () => { active = false; };
  }, [rawLogo]);

  return {
    name: info?.name || '',
    code: info?.code || '',
    empPrefix: info?.empPrefix || 'EMP', // Employee ID ka shuruaat (jaise RAJASHI-1001)
    logoUrl: blobLogo || rawLogo,
    updatedAt: info?.updatedAt,
  };
}

const CODE_KEY = 'geoattend_company_code';
export const getSavedCompanyCode = () => localStorage.getItem(CODE_KEY) || '';
export const saveCompanyCode = (code: string) => {
  if (code) localStorage.setItem(CODE_KEY, code.trim().toUpperCase());
};