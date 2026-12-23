import { cameraService, type CaptureResolution } from '../services/camera';

export function CameraResolution({ value, onChange, active = false }: {
  value: CaptureResolution;
  onChange: (value: CaptureResolution) => void;
  active?: boolean;
}) {
  return <div className="space-y-1 text-sm">
    <label className="block">Разрешение для этой вкладки
      <select className="input mt-1 w-full" value={value} onChange={event => {
        const selected = event.target.value === 'compact' ? 'compact' : 'standard';
        cameraService.setResolution(selected);
        onChange(selected);
      }}>
        <option value="standard">1280 × 720 · обычное</option>
        <option value="compact">640 × 360 · меньше нагрузка</option>
      </select>
    </label>
    <p className="text-white/70">Если кадры запаздывают, попробуйте 640 × 360. Проверьте, хорошо ли видны пальцы.
      Итоговый размер выбирает камера.{active ? ' При смене разрешения камера перезапустится.' : ''}</p>
  </div>;
}
