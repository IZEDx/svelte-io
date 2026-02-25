type OkResult<T> = {
	data: T;
};

type ErrorResult<T = string> = {
	error: T;
};

export type Result<T, E = string> = OkResult<T> | ErrorResult<E>;

export namespace Result {
	export function ok<T>(data: T): OkResult<T> {
		return { data };
	}

	export function isOk<T>(result: Result<T>): result is OkResult<T> {
		return (result as any).data !== undefined && (result as any).error === undefined;
	}

	export function error<E>(error: E): ErrorResult<E> {
		return { error };
	}

	export function isError<E>(result: Result<any, E>): result is ErrorResult<E> {
		return (result as any).data === undefined && (result as any).error !== undefined;
	}
}
