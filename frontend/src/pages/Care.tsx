import React, { useState } from 'react';
import { useLang } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import AppHeader from '@/components/sole/AppHeader';
import BottomNav from '@/components/sole/BottomNav';
import SoleAssistant from '@/components/sole/SoleAssistant';
import MedicalFooter from '@/components/sole/MedicalFooter';
import { useCaregivers, useAddCaregiver, useAlerts } from '@/hooks/useData';
import { Lock, Bell, BellOff, Plus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

const Care: React.FC = () => {
  const { t } = useLang();
  const { patient } = useAuth();
  const patientId = patient?.id || 'demo';
  
  const [tab, setTab] = useState<'caregivers' | 'alerts'>('caregivers');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('Child');
  const [newContact, setNewContact] = useState('');
  const [newThreshold, setNewThreshold] = useState(70);

  const { data: caregivers = [], isLoading: caregiversLoading } = useCaregivers(patientId);
  const { data: alerts = [], isLoading: alertsLoading } = useAlerts(patientId);
  const { mutate: addCaregiver, isPending } = useAddCaregiver();

  const handleAdd = () => {
    if (!newName || !newContact) { 
      toast.error('Please fill required fields'); 
      return; 
    }
    
    addCaregiver({
      id: '',
      patient_id: '',
      name: newName,
      relation: newRelation,
      contact: newContact,
      alert_threshold: newThreshold,
      alerts_enabled: true,
      last_alerted: null,
    }, {
      onSuccess: () => {
        setShowAdd(false);
        setNewName('');
        setNewContact('');
        setNewThreshold(70);
        toast.success('Caregiver added');
      },
      onError: () => {
        toast.error('Failed to add caregiver');
      }
    });
  };

  const relations = ['spouse', 'parent', 'child', 'friend', 'doctor', 'other'];

  return (
    <div className="min-h-screen bg-background pb-24">
      <AppHeader title={t('caregiver')} />
      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {/* Tabs */}
        <div className="flex rounded-lg bg-secondary p-1">
          <button onClick={() => setTab('caregivers')} className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${tab === 'caregivers' ? 'bg-card text-foreground medical-shadow' : 'text-text-secondary'}`}>
            {t('my_caregivers')}
          </button>
          <button onClick={() => setTab('alerts')} className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${tab === 'alerts' ? 'bg-card text-foreground medical-shadow' : 'text-text-secondary'}`}>
            {t('alert_log')}
          </button>
        </div>

        {tab === 'caregivers' && (
          <>
            {caregiversLoading ? (
              <div className="flex justify-center items-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : (
              <>
                {caregivers && caregivers.length > 0 ? (
                  caregivers.map(cg => (
                    <div key={cg.id} className="bg-card border border-border rounded-card p-4 medical-shadow">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-accent flex items-center justify-center text-primary font-bold text-sm">
                            {cg.name.split(' ').map(n => n[0]).join('')}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-foreground">{cg.name}</p>
                            <p className="text-xs text-text-secondary">{cg.relation} · {cg.contact}</p>
                            <p className="text-xs text-text-muted mt-0.5">
                              {cg.last_alerted ? `${t('last_alerted')}: ${new Date(cg.last_alerted).toLocaleDateString()}` : t('never_alerted')}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button className="p-1.5 rounded-lg hover:bg-secondary text-text-secondary">
                            {cg.alerts_enabled ? <Bell size={14} /> : <BellOff size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8">
                    <p className="text-sm text-text-secondary mb-4">{t('no_caregivers')}</p>
                  </div>
                )}
                
                <button 
                  onClick={() => setShowAdd(!showAdd)} 
                  className="w-full py-2.5 rounded-lg border-2 border-dashed border-border text-primary font-medium flex items-center justify-center gap-2 hover:bg-accent transition-colors">
                  <Plus size={16} /> {t('add_caregiver')}
                </button>

                {showAdd && (
                  <div className="bg-card border border-border rounded-card p-4 medical-shadow space-y-3 animate-fade-in">
                    <input
                      placeholder={t('full_name')}
                      value={newName}
                      onChange={e => setNewName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <select
                      value={newRelation}
                      onChange={e => setNewRelation(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {relations.map(r => <option key={r} value={r} className="capitalize">{r}</option>)}
                    </select>
                    <input
                      placeholder={t('contact_email_phone')}
                      value={newContact}
                      onChange={e => setNewContact(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <div>
                      <label className="text-xs text-text-secondary block mb-2">Threshold: {newThreshold}</label>
                      <input
                        type="range"
                        min="30"
                        max="100"
                        value={newThreshold}
                        onChange={e => setNewThreshold(parseInt(e.target.value))}
                        className="w-full"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => setShowAdd(false)} 
                        className="flex-1 py-2 text-sm rounded-lg border border-border text-foreground">
                        {t('cancel')}
                      </button>
                      <button 
                        onClick={handleAdd}
                        disabled={isPending}
                        className="flex-1 py-2 text-sm rounded-lg bg-primary text-primary-foreground font-medium disabled:opacity-50">
                        {isPending ? t('adding') : t('add')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {tab === 'alerts' && (
          <>
            {alertsLoading ? (
              <div className="flex justify-center items-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : (
              <>
                {alerts && alerts.length > 0 ? (
                  <div className="space-y-2">
                    {alerts.map(alert => (
                      <div key={alert.id} className="bg-card border border-border rounded-card p-3 medical-shadow text-sm">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <p className="font-medium text-foreground">{alert.caregiver_name}</p>
                            <p className="text-xs text-text-muted">{new Date(alert.timestamp).toLocaleString()}</p>
                          </div>
                          <span className={`text-xs font-medium px-2 py-1 rounded-pill ${alert.risk_score >= 70 ? 'bg-grade-danger/20 text-grade-danger' : 'bg-grade-watch/20 text-grade-watch'}`}>
                            Risk {alert.risk_score}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary">{alert.trigger_reason}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <p className="text-sm text-text-secondary">{t('no_alerts')}</p>
                  </div>
                )}
              </>
            )}
          </>
        )}

        <MedicalFooter />
      </div>
      <BottomNav />
      <SoleAssistant />
    </div>
  );
};

export default Care;
