import { useI18n } from '../i18n';
import type { Device } from '../lib/types';

interface DeviceStripProps {
  devices: Device[];
}

export function DeviceStrip({ devices }: DeviceStripProps) {
  const { t } = useI18n();
  const registered = devices.filter((device) => device.status === 'registered').length;

  return (
    <section className="card devices-card">
      <header className="card-head">
        <div>
          <h2>{t('devices.title')}</h2>
          <p className="card-sub">{t('devices.subtitle', { n: devices.length })}</p>
        </div>
        <span className="count-badge">
          {registered}/{devices.length}
        </span>
      </header>

      <div className="device-grid">
        {devices.map((device) => (
          <article key={device.id} className={`device-tile device-tile--${device.status}`}>
            <div className="device-top">
              <span className="device-model">Cisco {device.model}</span>
              <span className={`proto-pill proto-pill--${device.protocol.toLowerCase()}`}>
                {device.protocol}
              </span>
            </div>
            <div className="device-name">{t(device.labelKey)}</div>
            <div className="device-foot">
              <span className="device-ext">{t('devices.extension', { ext: device.extension })}</span>
              <span className="device-status">
                <span className={`status-dot status-dot--${device.status}`} aria-hidden />
                {t(`devices.${device.status}`)}
              </span>
            </div>
            <span className="device-fw">{t('devices.firmware', { v: device.firmware })}</span>
          </article>
        ))}
      </div>
    </section>
  );
}
