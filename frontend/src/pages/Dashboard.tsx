import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import AppHeader from '@/components/sole/AppHeader';
import BottomNav from '@/components/sole/BottomNav';
import SoleAssistant from '@/components/sole/SoleAssistant';
import MedicalFooter from '@/components/sole/MedicalFooter';
import RiskScore from '@/components/sole/RiskScore';
import GradeBadge from '@/components/sole/GradeBadge';
import ZoneBar from '@/components/sole/ZoneBar';
import { getRiskColor } from '@/lib/mockData';
import { usePatientSummary, useScanHistory, useCheckinHistory } from '@/hooks/useData';
import { LineChart, Line, ResponsiveContainer, ReferenceLine } from 'recharts';
import { TrendingUp, Activity, Droplets, Moon as MoonIcon, Lightbulb, Loader2 } from 'lucide-react';

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLang();
  const { patient } = useAuth();
  const patientId = patient?.id || 'demo';

  const { data: summary, isLoading: summaryLoading } = usePatientSummary(patientId);
  const { data: scans = [], isLoading: scansLoading } = useScanHistory(patientId, 30);
  const { data: checkins = [], isLoading: checkinsLoading } = useCheckinHistory(patientId, 30);

  const latestScan = scans && scans.length > 0 ? scans[scans.length - 1] : null;
  const prevScan = scans && scans.length > 1 ? scans[scans.length - 2] : null;
  const lastCheckin = checkins && checkins.length > 0 ? checkins[checkins.length - 1] : null;
  const firstName = patient?.name?.split(' ')[0] || 'Patient';

  const trendData = useMemo(() => {
    return scans?.slice(-7).map(s => ({ risk: s.overall_risk })) || [];
  }, [scans]);

  const zones = useMemo(() => {
    if (!latestScan) return [];
    return [
      { key: 'heel', score: latestScan.heel, prev: prevScan?.heel || latestScan.heel },
      { key: 'ball', score: latestScan.ball, prev: prevScan?.ball || latestScan.ball },
      { key: 'arch', score: latestScan.arch, prev: prevScan?.arch || latestScan.arch },
      { key: 'toe', score: latestScan.toe, prev: prevScan?.toe || latestScan.toe },
    ];
  }, [latestScan, prevScan]);

  const baselineDiffs = useMemo(() => {
    if (!summary?.baseline || !latestScan) {
      return { heel: 0, ball: 0, arch: 0, toe: 0 };
    }
    return {
      heel: latestScan.heel - summary.baseline.heel_avg,
      ball: latestScan.ball - summary.baseline.ball_avg,
      arch: latestScan.arch - summary.baseline.arch_avg,
      toe: latestScan.toe - summary.baseline.toe_avg,
    };
  }, [summary, latestScan]);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const isLoading = summaryLoading || scansLoading || checkinsLoading;

  if (isLoading && !latestScan) {
    return (
      <div className="min-h-screen bg-background pb-24 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin mx-auto mb-4 text-primary" />
          <p className="text-sm text-text-secondary">{t('loading')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <AppHeader title={t('dashboard')} />
      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {/* Greeting */}
        <div>
          <h1 className="text-xl font-bold text-foreground">{t('good_morning')}, {firstName}</h1>
          <p className="text-sm text-text-secondary">{today}</p>
          <p className="text-xs text-text-muted mt-0.5">{t('foot_health_glance')}</p>
        </div>

        {/* Risk Score Card */}
        {latestScan ? (
          <div className="bg-card border border-border rounded-card p-6 medical-shadow text-center">
            <RiskScore score={latestScan.overall_risk} />
            <p className="text-sm font-medium text-text-secondary mt-1">{t('overall_risk')}</p>
            <div className="mt-2">
              <GradeBadge grade={latestScan.grade} />
            </div>
            <div className="flex items-center justify-center gap-2 mt-3">
              <TrendingUp size={14} className={latestScan.trend_pct > 0 ? 'text-grade-danger' : 'text-grade-safe'} />
              <span className={`text-sm font-medium ${latestScan.trend_pct > 0 ? 'text-grade-danger' : 'text-grade-safe'}`}>
                {latestScan.trend_pct > 0 ? '↑' : '↓'} {Math.abs(latestScan.trend_pct)}% {t('from_last_scan')}
              </span>
            </div>
            <p className="text-xs text-text-muted mt-1">{t('last_scanned')}: {new Date(latestScan.timestamp).toLocaleDateString()}</p>
            <button onClick={() => navigate('/scan')} className="mt-4 w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-opacity">
              {t('scan_today')}
            </button>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-card p-6 medical-shadow text-center">
            <p className="text-sm text-text-secondary mb-4">{t('no_scans_yet')}</p>
            <button onClick={() => navigate('/scan')} className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-opacity">
              {t('take_first_scan')}
            </button>
          </div>
        )}

        {/* Zone Scores */}
        {zones.length > 0 && (
          <div className="grid grid-cols-4 gap-2">
            {zones.map(z => {
              const colorClass = getRiskColor(z.score);
              return (
                <div key={z.key} className="bg-card border border-border rounded-card p-3 text-center medical-shadow">
                  <p className="text-xs font-medium text-text-secondary">{t(z.key)}</p>
                  <p className={`text-xl font-bold ${colorClass}`}>{z.score}</p>
                  <div className="mt-1 h-1 bg-secondary rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${z.score < 40 ? 'bg-grade-safe' : z.score < 70 ? 'bg-grade-watch' : 'bg-grade-danger'}`} style={{ width: `${z.score}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 7-day Trend */}
        {trendData.length > 0 && (
          <div className="bg-card border border-border rounded-card p-4 medical-shadow">
            <h3 className="text-sm font-semibold text-foreground mb-2">{t('trend_7day')}</h3>
            <ResponsiveContainer width="100%" height={100}>
              <LineChart data={trendData}>
                <Line type="monotone" dataKey="risk" stroke="hsl(174, 84%, 32%)" strokeWidth={2} dot={false} />
                <ReferenceLine y={70} stroke="hsl(0, 72%, 51%)" strokeDasharray="4" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Baseline Comparison */}
        {summary?.baseline && latestScan && (
          <div className="bg-card border border-border rounded-card p-4 medical-shadow">
            <h3 className="text-sm font-semibold text-foreground mb-3">{t('compared_baseline')}</h3>
            <div className="space-y-2">
              {Object.entries(baselineDiffs).map(([zone, diff]) => (
                <div key={zone} className="flex items-center justify-between text-sm">
                  <span className="text-text-secondary capitalize">{t(zone)}</span>
                  <span className={`font-medium ${diff > 10 ? 'text-grade-danger' : diff > 3 ? 'text-grade-watch' : 'text-grade-safe'}`}>
                    {diff > 0 ? `+${diff}%` : diff < 0 ? `${diff}%` : '0%'} {diff > 3 ? t('above_baseline') : diff < -3 ? t('below_baseline') : t('stable')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Vitals Summary */}
        <div className="bg-card border border-border rounded-card p-4 medical-shadow">
          <div className="grid grid-cols-3 gap-4">
            <div className="text-center">
              <Droplets size={18} className="mx-auto text-primary mb-1" />
              <p className="text-lg font-bold text-foreground">{lastCheckin?.blood_sugar || '--'}</p>
              <p className="text-xs text-text-muted">{t('blood_sugar_unit')}</p>
            </div>
            <div className="text-center">
              <Activity size={18} className="mx-auto text-primary mb-1" />
              <p className="text-lg font-bold text-foreground">{lastCheckin?.steps?.toLocaleString() || '--'}</p>
              <p className="text-xs text-text-muted">{t('steps')}</p>
            </div>
            <div className="text-center">
              <MoonIcon size={18} className="mx-auto text-primary mb-1" />
              <p className="text-lg font-bold text-foreground">{lastCheckin?.sleep_hours || '--'}</p>
              <p className="text-xs text-text-muted">{t('hours')}</p>
            </div>
          </div>
          <button onClick={() => navigate('/checkin')} className="w-full mt-3 py-2 text-sm font-medium text-primary hover:bg-accent rounded-lg transition-colors">
            {t('log_vitals')}
          </button>
        </div>

        {/* AI Insight */}
        {latestScan && lastCheckin && (
          <div className="bg-accent border-l-4 border-primary rounded-card p-4">
            <div className="flex items-start gap-2">
              <Lightbulb size={18} className="text-primary mt-0.5 flex-shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-foreground">{t('ai_insight')}</h3>
                <p className="text-sm text-text-secondary mt-1 leading-relaxed">
                  Your {latestScan.heel > latestScan.ball && latestScan.heel > latestScan.arch ? 'heel' : 'foot'} risk is at {latestScan.overall_risk}/100. 
                  {lastCheckin.blood_sugar && lastCheckin.blood_sugar > 160 ? ` Your blood sugar was elevated at ${lastCheckin.blood_sugar} mg/dL.` : ''}
                  {' '}Monitor daily and follow your care plan.
                </p>
              </div>
            </div>
          </div>
        )}

        <MedicalFooter />
      </div>
      <BottomNav />
      <SoleAssistant />
    </div>
  );
};

export default Dashboard;
