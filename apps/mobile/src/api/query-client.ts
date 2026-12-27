import { QueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      // Retry when the connection fails, but not when the server has answered with a refusal.
      retry: (failures, error) =>
        failures < 2 && !(isAxiosError(error) && (error.response?.status ?? 500) < 500),
    },
  },
});
