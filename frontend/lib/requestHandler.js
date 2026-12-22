export async function requestHandler(
  api,
  loadingOrOptions,
  onSuccess,
  onError,
  apiName = api?.name || "API request"
) {
  const usesOptions = loadingOrOptions !== null &&
    typeof loadingOrOptions === "object";
  const options = usesOptions ? loadingOrOptions : {};
  const setLoading = usesOptions ? options.setLoading : loadingOrOptions;
  const requestName = options.apiName || apiName;

  try {
    if (typeof api !== "function") {
      throw new Error("API function is not defined");
    }

    const response = await api();
    const { data, status } = response || {};

    if (!Number.isInteger(status) || status < 200 || status >= 300) {
      const error = new Error(
        data?.detail || data?.message || `Error: ${status ?? "unknown status"}`
      );
      error.status = status;
      if (status === 401) error.code = "AUTH";
      onError?.(error.message);
      return { ok: false, data, error };
    } else if (data?.success === false) {
      const error = new Error(data.message || "Request failed.");
      error.status = status;
      onError?.(error.message);
      return { ok: false, data, error };
    } else {
      onSuccess?.(data);
      return { ok: true, data };
    }
  } catch (error) {
    const requestError = error instanceof Error
      ? error
      : new Error(error?.message || `Request failed: ${requestName}`);
    onError?.(requestError.message);
    return { ok: false, error: requestError };
  } finally {
    if (typeof setLoading === "function") setLoading(false);
  }
}
