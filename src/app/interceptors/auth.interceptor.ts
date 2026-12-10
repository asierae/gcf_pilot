import { inject } from "@angular/core";
import { HttpInterceptorFn, HttpErrorResponse } from "@angular/common/http";
import { Router } from "@angular/router";
import { catchError, throwError } from "rxjs";
import { ApiService } from "../services/api.service";

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const apiService = inject(ApiService);

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401) {
        // Clear the token and redirect to login
        apiService.clearToken();
        sessionStorage.removeItem("current_user");
        router.navigate(["/login"], {
          queryParams: { expired: "true" },
        });
      }
      return throwError(() => error);
    }),
  );
};