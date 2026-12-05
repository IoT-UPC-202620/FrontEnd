import { Injectable } from '@angular/core';
import { catchError, map, Observable } from 'rxjs';
import { BaseService } from '../../../shared/services/base.service';
import { CommonArea, DoorDevice } from '../model/common-area.model';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class CommonAreaService extends BaseService<CommonArea> {

  constructor() {
    super();
    this.resourceEndpoint = environment.commonAreaEndpointPath;
  }

  /** Vincula la puerta IoT (ESP32) que controla el area; null la desvincula. Solo ADMIN. */
  linkDoor(commonAreaId: number, doorDeviceId: number | null): Observable<CommonArea> {
    return this.http
      .put<CommonArea>(`${this.resourcePath()}/${commonAreaId}/door`, { doorDeviceId }, this.httpOptions)
      .pipe(catchError(this.handleError));
  }

  /** Puertas IoT registradas en IoT Access Management (solo ADMIN). */
  getDoorDevices(): Observable<DoorDevice[]> {
    const url = `${this.serverBaseUrl.replace(/\/+$/, '')}${environment.iotDevicesEndpointPath}`;
    return this.http
      .get<DoorDevice[]>(url, this.httpOptions)
      .pipe(
        map(devices => devices.filter(device => device.deviceType === 'DOOR')),
        catchError(this.handleError)
      );
  }
}
