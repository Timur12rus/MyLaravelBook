# Глава 3. Аутентификация: регистрация и вход

> **Проект главы:** делаем BBoard живым — посетители могут создать аккаунт, войти и
> выйти. Пишем аутентификацию **руками, без стартовых пакетов**: хэширование паролей,
> сессии, CSRF-защита, Form Requests, middleware — чтобы понимать каждый винтик,
> а не нажимать кнопки вслепую.

---

## 3.1. Введение

До сих пор BBoard был красивой витриной без людей: объявления есть, авторы есть, но
войти в проект нельзя никому. Между тем всё остальное — создание объявлений, избранное,
модерация — имеет смысл только для пользователей, которые **вошли в систему**.

**Бизнес-задача этой главы:**

- регистрация нового пользователя по email и паролю;
- вход в аккаунт и выход из него;
- интерфейс, который зависит от состояния гостя: в шапке то «Войти / Регистрация»,
  то имя пользователя и кнопка «Выйти»;
- фундамент для будущих глав: в главе 5 только авторизованный пользователь сможет
  создать объявление, в главе 9 появятся роли модератора.

**Почему пишем руками, а не ставим Laravel Breeze?** Breeze — прекрасный пакет,
и для реального проекта мы бы поставили именно его. Но он генерирует готовый код,
и для обучающегося он остаётся «магией»: почему после входа вызывается
`regenerate()`, зачем POST вместо GET у выхода, что за 419-я ошибка. Один раз,
в учебном проекте, аутентификацию стоит собрать руками — после этого код Breeze
читается как открытая книга, и вы сможете его осознанно настраивать.

**Правило, которое действует с первых строк главы:** пароль пользователя никогда не
хранится в открытом виде и никогда не попадает в логи. Всё, что вы увидите дальше,
следует этому правилу.

---

## 3.2. Теоретическая база

### 3.2.1. Аутентификация и авторизация — разные вещи

Пара терминов, которые часто путают:

| Термин | Вопрос | Пример в BBoard |
|---|---|---|
| **Аутентификация** (authentication) | «Кто ты?» | Регистрация, вход по email и паролю |
| **Авторизация** (authorization) | «Что тебе можно?» | Автор объявления может его редактировать, чужак — нет |

В этой главе — аутентификация. Авторизация (проверка прав через Policies и Gates)
— тема главы 9. Разделение не академическое: это два независимых механизма с
разными ошибками и разными инструментами.

### 3.2.2. Хэширование паролей: почему «шифрование» — неправильное слово

**Хэш-функция** превращает строку любой длины в строку фиксированной длины так, что
обратное преобразование невозможно. Из хэша пароля нельзя «расшифровать» пароль —
можно только взять введённый при входе пароль, прогнать через ту же функцию и
сравнить результат.

Почему нельзя шифровать пароли? Потому что шифрование обратимо: ключ от шифра,
лежащий на том же сервере, превращает «защиту» в формальность. При утечке базы
злоумышленник получает ключ вместе с данными. Хэш же при утечке нужно **подбирать**.

Для паролей годятся не любые хэш-функции, а **медленные, специального назначения**:

- **bcrypt** — классика, проверена десятилетиями; параметр *cost* управляет
  стоимостью вычисления (10–12 — обычные значения);
- **Argon2id** — победитель конкурса Password Hashing Competition, современнее,
  умеет ограничивать и память, и процессорное время.

MD5, SHA-1, SHA-256 — **не годятся**: они быстрые, а быстрота здесь враг.
Злоумышленник с украденной базой перебирает миллиарды паролей в секунду на видеокартах.
Медленный хэш делает перебор в тысячи раз дороже.

**Соль.** Если два пользователя выберут одинаковый пароль, их хэши совпадут — и по
таблице заранее посчитанных хэшей (rainbow tables) пароль будет раскрыт. Поэтому к
паролю перед хэшированием добавляется случайная строка — соль — и хранится прямо
внутри хэша. Функции PHP `password_hash()` / `password_verify()` и фасад Laravel
`Hash` делают всё это автоматически:

```php
// Создание хэша: соль генерируется и «вшивается» в результат сама.
$hash = Hash::make('секрет');   // $2y$12$7Kq...

// Проверка: читает соль из хэша, пересчитывает, сравнивает.
Hash::check('секрет', $hash);   // true
```

Хэш bcrypt выглядит как `$2y$12$...`: алгоритм, cost, соль, хэш. Laravel по
умолчанию использует bcrypt (настраивается в `config/hashing.php`), и менять это
не нужно — но теперь вы знаете, что видите.

### 3.2.3. Сессии: как сервер узнаёт пользователя во второй раз

HTTP не помнит ничего: каждый запрос — независимый. Как после входа сервер понимает,
что следующий запрос делает тот же человек? Через **сессию**:

1. При первом визите Laravel создаёт запись сессии с большим случайным
   идентификатором и отправляет браузеру cookie с этим идентификатором.
2. Браузер прикладывает cookie к каждому следующему запросу.
3. Сервер по идентификатору находит запись сессии — в ней и лежит «кто вошёл»
   (id пользователя) и прочие данные.

Успешный вход — это по сути одна строка в сессии. Laravel хранит сессии там,
куда указывает `SESSION_DRIVER` в `.env`. В Laravel 11+ по умолчанию — **database**:
дефолтная миграция `0001_01_01_000000_create_users_table.php` создаёт не только
`users`, но и таблицы `password_reset_tokens` и `sessions`. Учебный проект с SQLite
работает с сессиями в БД без единой строки нашего кода — приятный бонус дефолта.

Cookie сессии защищены флагами `HttpOnly` (JavaScript не может прочитать cookie —
кража через XSS затруднена) и `SameSite` (не отправляется с чужих сайтов — часть
защиты от CSRF, о нём ниже).

**Session fixation.** Атака: злоумышленник подсунул жертве *известный ему*
идентификатор сессии (ссылкой, вредоносным сайтом); жертва входит — и злоумышленник
заходит в её аккаунт с тем же id. Лекарство — **создавать новую сессию сразу после
входа** (`session()->regenerate()`), обрывая связь со старым идентификатором. Это
не «опциональная красивость», а обязательный шаг.

### 3.2.4. CSRF: подделка запроса и токен

**CSRF (Cross-Site Request Forgery)** — атака, при которой злоумышленник заставляет
браузер залогиненного пользователя отправить запрос на ваш сайт без его ведома.
Классика: на вредоносной странице спрятана форма, которая сама отправляется на
`https://bboard.example/logout` или даже `/listings/delete/42`. Браузер честно
приложит cookie сессии — и сервер выполнит запрос, думая, что его сделал
пользователь.

Защита — **CSRF-токен**: случайная строка, которую Laravel кладёт в сессию и
проставляет в каждую форму скрытым полем. Приём POST-запроса без токена (или с
чужим) отклоняется ошибкой **419 Page Expired**. В Blade это одна директива:

```blade
<form method="POST" action="{{ route('logout') }}">
    @csrf
    <button type="submit">Выйти</button>
</form>
```

Проверку выполняет middleware `VerifyCsrfToken` из группы `web` — он работает
всегда, просто раньше вы не отправляли POST-запросов.

### 3.2.5. Middleware и механика входа изнутри

**Middleware** — прослойки в конвейере обработки запроса: каждый запрос проходит
через цепочку (сессии → CSRF → ...), каждый ответ — обратно. Группы `web` и `auth`
(файл `bootstrap/app.php` в Laravel 11+) собирают типовые наборы middleware.
Нам важны два готовых алиаса:

| Middleware | Пропускает | Куда уводит «неправильного» |
|---|---|---|
| `guest` | Только **не** вошедших | Вошедшего — с `/login` прочь (ему там делать нечего) |
| `auth` | Только **вошедших** | Гостя — на страницу входа (запомнив, куда он хотел) |

**Что происходит при `Auth::attempt(['email' => ..., 'password' => ...])`:**

```text
attempt()
  │
  ├─ 1. UserProvider (Eloquent) ищет пользователя: WHERE email = ?
  │
  ├─ 2. Нет пользователя → провал.  Есть → Hash::check(пароль, хэш)
  │
  ├─ 3. Провал → false, вы показываете ошибку.
  │
  └─ 4. Успех → id пользователя записывается в сессию.
         Все следующие запросы: Auth::user() поднимает его из сессии.
```

Где настроено «кого ищем и по каким полям» — `config/auth.php`: guard `web`
использует provider `users`, тот — модель `App\Models\User` (унаследованная от
`Authenticatable`). Ничего менять не нужно: дефолты Laravel подходят BBoard как
влитые.

---

## 3.3. Практика: регистрация и вход на BBoard

### 3.3.0. Шаг 0. Проектируем флоу и маршруты

Прежде чем писать код — карта того, что строим:

| Маршрут | Метод | Middleware | Что делает |
|---|---|---|---|
| `/register` | GET | `guest` | Показывает форму регистрации |
| `/register` | POST | `guest` | Создаёт пользователя, входит |
| `/login` | GET | `guest` | Показывает форму входа |
| `/login` | POST | `guest`, `throttle:5,1` | Проверяет пароль, входит |
| `/logout` | POST | `auth` | Выходит |

Два решения, на которые обратите внимание:

1. **Выход — POST, а не GET.** Если бы выход был ссылкой `GET /logout`, любой сайт
   мог бы вставить `<img src="https://bboard.example/logout">` и выкидывать
   пользователей из аккаунтов. POST-форма + CSRF-токен закрывают вопрос.
2. **На POST `/login` вешаем `throttle:5,1`** — не более 5 запросов в минуту
   с одного IP. Брутфорс пароля через форму становится бессмысленным.

### 3.3.1. Шаг 1. Единые правила пароля: `Password::defaults()`

Требования к паролю («не короче 8, буквы и цифры») понадобятся и при регистрации,
и, возможно, при смене пароля в будущем. Определим их в **одном месте** —
`app/Providers/AppServiceProvider.php` (там уже есть `preventLazyLoading` из
главы 2):

```php
<?php

declare(strict_types=1);

namespace App\Providers;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

final class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        Model::preventLazyLoading(! $this->app->isProduction());

        // Требования к паролю по всему приложению.
        // Дописывать "не менее 8 символов" в каждой форме больше не нужно.
        Password::defaults(fn (): Password => Password::min(8)->letters()->numbers());
    }
}
```

Метод `letters()` требует хотя бы одну букву, `numbers()` — цифру. Правило
`Password::defaults()` в любой форме теперь раскрывается в полный набор.

### 3.3.2. Шаг 2. Form Requests: правила входа и регистрации

Валидация живёт в Form Request — классах-запросах (создаём генератором):

```bash
php artisan make:request RegisterUserRequest
php artisan make:request LoginUserRequest
```

**`app/Http/Requests/RegisterUserRequest.php`:**

```php
<?php

declare(strict_types=1);

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rules\Password;

final class RegisterUserRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:50'],
            // lowercase приводит email к нижнему регистру ДО проверки
            // уникальности: Ivan@mail.ru и ivan@mail.ru не станут двумя
            // разными аккаунтами.
            'email' => [
                'required', 'string', 'lowercase', 'email:rfc',
                'max:120', 'unique:users,email',
            ],
            'password' => ['required', 'string', 'confirmed', Password::defaults()],
        ];
    }
}
```

Разбор ключевых правил:

- **`confirmed`** — поле обязано прийти парой `password` + `password_confirmation`
  с одинаковыми значениями. Классический приём для форм «введите пароль ещё раз».
- **`unique:users,email`** — проверка, что такой email ещё не занят. Дубликат
  отсечёт и БД (unique-индекс из дефолтной миграции), но правило даёт человеку
  понятное сообщение об ошибке, а не 500-ю.
- **`lowercase`** — нормализация email. Мы исходим из того, что `Ivan@Mail.RU` и
  `ivan@mail.ru` — один ящик.

**`app/Http/Requests/LoginUserRequest.php`** — здесь появится и логика входа:

```php
<?php

declare(strict_types=1);

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

final class LoginUserRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ];
    }

    /**
     * Пытаемся войти. Неудача — стандартное валидационное исключение,
     * поэтому ошибка появится в форме под полем email, как и положено.
     */
    public function authenticate(): void
    {
        if (! Auth::attempt($this->only('email', 'password'))) {
            throw ValidationException::withMessages([
                // Сообщение специально одно для всех случаев: не раскрываем,
                // существует ли такой email в базе (об этом — в Best Practices).
                'email' => 'Неверный email или пароль.',
            ]);
        }
    }
}
```

`$this->only('email', 'password')` берёт из запроса ровно два поля — это защищает
от приёма посторонних полей (например, подсовываемого в форму `remember` или
`is_admin`) в аутентификацию.

### 3.3.3. Шаг 3. Контроллер `AuthController`

Один контроллер на всё — для проекта этого размера правильно; в больших приложениях
формы регистрации и сессии разносят по отдельным контроллерам.

```bash
php artisan make:controller AuthController
```

`app/Http/Controllers/AuthController.php`:

```php
<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Http\Requests\LoginUserRequest;
use App\Http\Requests\RegisterUserRequest;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\View\View;

final class AuthController extends Controller
{
    // ── Регистрация ──────────────────────────────────────────────────

    public function showRegister(): View
    {
        return view('auth.register');
    }

    public function register(RegisterUserRequest $request): RedirectResponse
    {
        $data = $request->validated();

        // Пароль в БД не хранится никогда — только хэш.
        $data['password'] = Hash::make($data['password']);

        $user = User::query()->create($data);

        // Нового пользователя сразу логиним — человек не должен
        // после регистрации отдельно «входить» в только что созданный аккаунт.
        Auth::login($user);
        $request->session()->regenerate();

        return redirect()
            ->route('home')
            ->with('success', "Добро пожаловать, {$user->name}! Аккаунт создан.");
    }

    // ── Вход ─────────────────────────────────────────────────────────

    public function showLogin(): View
    {
        return view('auth.login');
    }

    public function login(LoginUserRequest $request): RedirectResponse
    {
        $request->authenticate();

        // Новая сессия после входа — защита от session fixation (теория 3.2.3).
        $request->session()->regenerate();

        // intended(): если гостя отправило на /login со страницы X,
        // после входа вернём его на X. Если он пришёл напрямую — на главную.
        return redirect()
            ->intended(route('home'))
            ->with('success', 'С возвращением!');
    }

    // ── Выход ────────────────────────────────────────────────────────

    public function logout(Request $request): RedirectResponse
    {
        Auth::logout();

        // Уничтожаем сессию и CSRF-токен: после выхода они «сгорают».
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()
            ->route('home')
            ->with('success', 'Вы вышли из аккаунта.');
    }
}
```

Методы `with('success', ...)` кладут «флеш-сообщение» — строку, живущую ровно один
следующий запрос. Мы выведем её в layout, это стандартный способ показать
«результат действия» после редиректа.

### 3.3.4. Шаг 4. Маршруты

`routes/web.php` — приводим к виду:

```php
<?php

declare(strict_types=1);

use App\Http\Controllers\AuthController;
use App\Http\Controllers\HomeController;
use Illuminate\Support\Facades\Route;

Route::get('/', HomeController::class)->name('home');

// Гостям — формы и обработчики регистрации и входа.
Route::middleware('guest')->group(function (): void {
    Route::get('/register', [AuthController::class, 'showRegister'])->name('register');
    Route::post('/register', [AuthController::class, 'register'])->name('register.store');

    Route::get('/login', [AuthController::class, 'showLogin'])->name('login');
    // Не больше 5 попыток в минуту с одного IP.
    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:5,1')
        ->name('login.store');
});

// Выход: только POST и только для вошедших.
Route::post('/logout', [AuthController::class, 'logout'])
    ->middleware('auth')
    ->name('logout');
```

Запомните пару оговорок:

- Маршрут входа **обязан** называться `login`. Когда middleware `auth` ловит гостя,
  Laravel отправляет его именно на `route('login')` — это соглашение фреймворка.
- Имена `register`, `login`, `logout` тоже входят в «де-факто стандарт»: их ожидают
  пакеты (тот же Breeze при желании доустановится поверх без конфликтов).

### 3.3.5. Шаг 5. Layout с шапкой и формы

Пока у нас один самодостаточный шаблон `home.blade.php`. Со вводом авторизации
шапка («Войти / имя пользователя») нужна на **каждой** странице — время для
общего layout. Создаём `resources/views/layouts/app.blade.php`:

```blade
<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>@yield('title', 'BBoard') — BBoard</title>
    {{-- CSS из главы 1 --}}
    <link rel="stylesheet" href="{{ asset('css/app.css') }}">
</head>
<body>
<header class="site-header">
    <nav class="site-nav">
        <a href="{{ route('home') }}" class="brand">BBoard</a>

        <span class="spacer"></span>

        @auth
            {{-- auth()->user() — текущий пользователь, поднятый из сессии --}}
            <span class="nav-user">{{ auth()->user()->name }}</span>
            <form method="POST" action="{{ route('logout') }}">
                @csrf
                <button type="submit" class="btn-link">Выйти</button>
            </form>
        @endauth

        @guest
            <a href="{{ route('login') }}">Войти</a>
            <a href="{{ route('register') }}" class="btn btn-primary">Регистрация</a>
        @endguest
    </nav>
</header>

@if (session('success'))
    <div class="flash" role="status">{{ session('success') }}</div>
@endif

<main class="container">
    @yield('content')
</main>
</body>
</html>
```

Директивы **`@guest` / `@auth`** — читаемая замена `if (auth()->check())` в
шаблонах. CSRF-токен стоит прямо в форме выхода — на практике вы сейчас увидите,
что будет без него.

**Форма регистрации** — `resources/views/auth/register.blade.php`:

```blade
@extends('layouts.app')

@section('title', 'Регистрация')

@section('content')
<div class="auth-box">
    <h1>Создать аккаунт</h1>
    <p class="muted">Публикуйте объявления, сохраняйте избранное.</p>

    <form method="POST" action="{{ route('register.store') }}">
        @csrf

        <div class="field">
            <label for="name">Имя</label>
            <input id="name" name="name" type="text"
                   value="{{ old('name') }}" required autofocus maxlength="50">
            @error('name') <p class="error">{{ $message }}</p> @enderror
        </div>

        <div class="field">
            <label for="email">Email</label>
            <input id="email" name="email" type="email"
                   value="{{ old('email') }}" required autocomplete="email">
            @error('email') <p class="error">{{ $message }}</p> @enderror
        </div>

        <div class="field">
            <label for="password">Пароль</label>
            <input id="password" name="password" type="password" required
                   autocomplete="new-password" minlength="8">
            @error('password') <p class="error">{{ $message }}</p> @enderror
        </div>

        <div class="field">
            <label for="password_confirmation">Повторите пароль</label>
            <input id="password_confirmation" name="password_confirmation"
                   type="password" required autocomplete="new-password">
        </div>

        <button type="submit" class="btn btn-primary">Зарегистрироваться</button>
    </form>

    <p class="muted">Уже есть аккаунт? <a href="{{ route('login') }}">Войти</a></p>
</div>
@endsection
```

Три приёма, на которые смотреть:

- **`old('name')`** — после неудачной валидации Laravel вернёт пользователя на форму
  с заполненными полями: заново набирать имя и email не придётся (пароли — не
  возвращаются никогда, и это правильно).
- **`@error('name')`** — блок ошибки поля; переменная `$message` содержит текст.
  В `$errors` Laravel кладёт все ошибки валидации — Form Request, бросив
  исключение, сам делает редирект обратно на форму.
- **`autocomplete="new-password"`** — подсказка менеджерам паролей: «предложи
  сгенерировать новый», а не «подставь сохранённый от другого сайта».

**Форма входа** — `resources/views/auth/login.blade.php`:

```blade
@extends('layouts.app')

@section('title', 'Вход')

@section('content')
<div class="auth-box">
    <h1>Вход</h1>

    <form method="POST" action="{{ route('login.store') }}">
        @csrf

        <div class="field">
            <label for="email">Email</label>
            <input id="email" name="email" type="email"
                   value="{{ old('email') }}" required autofocus autocomplete="email">
            @error('email') <p class="error">{{ $message }}</p> @enderror
        </div>

        <div class="field">
            <label for="password">Пароль</label>
            <input id="password" name="password" type="password"
                   required autocomplete="current-password">
            {{-- Ошибка логина приходит в поле "email" из authenticate() --}}
        </div>

        <button type="submit" class="btn btn-primary">Войти</button>
    </form>

    <p class="muted">Нет аккаунта? <a href="{{ route('register') }}">Зарегистрируйтесь</a></p>
</div>
@endsection
```

**Стили форм** — добавьте в ваш CSS-файл из главы 1:

```css
.site-header {
    border-bottom: 1px solid #e2e8f0;
    background: #fff;
}
.site-nav {
    max-width: 960px;
    margin: 0 auto;
    padding: 12px 16px;
    display: flex;
    align-items: center;
    gap: 16px;
}
.site-nav .brand {
    font-weight: 700;
    font-size: 18px;
    color: #0f3a6d;
    text-decoration: none;
}
.site-nav .spacer { flex: 1; }
.nav-user { color: #475569; }

.flash {
    max-width: 960px;
    margin: 12px auto 0;
    padding: 10px 14px;
    border-radius: 8px;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    color: #065f46;
}

.auth-box {
    max-width: 400px;
    margin: 48px auto;
    padding: 24px;
    background: #fff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
}
.field { margin-bottom: 16px; }
.field label {
    display: block;
    font-size: 14px;
    font-weight: 600;
    margin-bottom: 4px;
}
.field input {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 12px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    font-size: 15px;
}
.field input:focus {
    outline: 2px solid #93c5fd;
    border-color: #3b82f6;
}
.error { color: #dc2626; font-size: 13px; margin: 4px 0 0; }
.muted { color: #64748b; font-size: 14px; }

.btn {
    display: inline-block;
    padding: 9px 16px;
    border-radius: 8px;
    border: 1px solid transparent;
    font-size: 15px;
    text-decoration: none;
    cursor: pointer;
}
.btn-primary {
    background: #2563eb;
    color: #fff;
}
.btn-primary:hover { background: #1d4ed8; }
.btn-link {
    background: none;
    border: none;
    color: #2563eb;
    cursor: pointer;
    font-size: 15px;
}
```

### 3.3.6. Шаг 6. Главная страница въезжает в layout

`resources/views/home.blade.php` — разметку шапки мы вынесли в layout, поэтому
шаблон сжимается до содержимого (сетка карточек — из главы 2):

```blade
@extends('layouts.app')

@section('title', 'Свежие объявления')

@section('content')
<h1>Свежие объявления</h1>

<div class="grid">
    @forelse ($listings as $listing)
        <article class="card">
            <p class="city">{{ $listing->category->name }}</p>
            <h3>{{ $listing->title }}</h3>

            <p class="price">
                @if ($listing->price !== null)
                    {{ number_format((float) $listing->price, thousands_separator: ' ') }} ₽
                @else
                    <em>Цена не указана</em>
                @endif
            </p>

            <p class="city">
                {{ $listing->user->name }}
                · {{ $listing->published_at->format('d.m.Y') }}
            </p>
        </article>
    @empty
        <p>Пока ничего не продаётся — станьте первым продавцом!</p>
    @endforelse
</div>
@endsection
```

### 3.3.7. Шаг 7. Проверяем всё руками

Пройдите полный цикл в браузере:

1. `/register` — создайте аккаунт. Должен произойти редирект на главную с
   флеш-сообщением, в шапке — ваше имя и «Выйти».
2. Посмотрите хэш пароля в tinker:

```bash
php artisan tinker
```

```php
App\Models\User::query()->latest('id')->first()->password;
// "$2y$12$Kq..." — bcrypt-хэш, никаких «секретов» в открытом виде
```

3. «Выйти» → «Войти» с тем же паролем. Попробуйте **неверный** пароль — ошибка
   под полем email, форма не очистилась.
4. Под логином откройте `/login` — middleware `guest` не покажет форму.
5. Умышленно уберите `@csrf` из формы входа и отправьте её — увидите **419**.
   Верните директиву на место.
6. Быстро отправьте форму входа 6–7 раз — ответ **429 Too Many Requests**:
   работает `throttle:5,1`.

**Чек-лист главы:**

- [ ] Регистрация через `/register` работает, после неё вы авторизованы
- [ ] В таблице `users` пароль хранится как `$2y$...`-хэш, а не текст
- [ ] Повторная регистрация с тем же email показывает ошибку валидации
- [ ] Вход с неверным паролем — ошибка под полем, поля формы не очищены
- [ ] Выход — кнопкой POST-формы, а не ссылкой
- [ ] Открытый под логином `/login` не показывает форму (middleware `guest`)
- [ ] POST без `@csrf` отвечает 419, а 6-я попытка входа в минуту — 429

---

## 3.4. Подводные камни и Best Practices

1. **Ошибка входа — одна для всех случаев.** «Неверный email **или** пароль» —
   намеренно: если писать «такого email нет» и «неверный пароль» по-разному,
   злоумышленник с помощью формы логина соберёт список существующих email
   (user enumeration) и точечно брутфорсить их. Не помогайте ему.

2. **`regenerate()` и `invalidate()` — не декорации.** Пропустили `regenerate()`
   после входа — открыли атаку session fixation; пропустили `invalidate()` при
   выходе — «мёртвая» сессия с CSRF-токеном продолжит гулять. Две строки, которые
   нельзя «оптимизировать».

3. **Выход — только POST.** Ссылка `GET /logout` — готовый CSRF-пейлоад в атрибуте
   `<img>`. Всё, что меняет состояние сервера (вход, выход, создание, удаление),
   — POST/PUT/PATCH/DELETE + CSRF-токен.

4. **Throttle на обработчиках входа.** `throttle:5,1` на маршруте — броня против
   перебора паролей. Для строгих случаев Laravel умеет лимитировать по email+IP
   (`RateLimiter` facade) — но начните хотя бы с маршрута.

5. **Не логируйте пароли.** В `stack`-канале логов по умолчанию скрываются поля
   `password` и `password_confirmation` (`config/logging.php`, ключ
   `privilege_sanitization`... точнее — санитайзеры логов Laravel делают это из
   коробки). Пишите свои логи аккуратно: `$request->all()` в лог — плохая привычка.

6. **`User::create($request->all())` — нельзя.** Массовое присвоение чужих полей
   (например, `is_admin`) — та же дыра, что мы закрывали `$fillable` в главе 2.
   Наша связка: `validated()` из Form Request + явный `Hash::make()` для пароля.

7. **Сообщения валидации — на английском из коробки.** Это нормально для старта:
   скопируйте `lang/en` в `lang/ru` и переведите нужные строки либо поставьте
   готовый набор переводов `laravel-lang/lang`. В этой книге мы держим дефолт,
   чтобы не раздувать листинги.

8. **Атрибуты `autocomplete` — безопасность и удобство.** `current-password` на
   входе, `new-password` на регистрации/смене пароля, `email` у почты. Менеджеры
   паролей работают лучше, фишинг-формы подделать сложнее.

9. **Не отправляйте хэш пароля во вьюхи.** Привычка из главы 2 здесь важнее, чем
   где-либо: жадная загрузка с выбором колонок (`user:id,name`) не тащит хэш в
   шаблоны, даже случайно.

---

## 3.5. Резюме главы

- Разделили **аутентификацию** («кто ты») и **авторизацию** («что тебе можно») —
  займёмся второй в главе 9.
- Поняли **хэширование паролей**: медленные функции (bcrypt/Argon2id), соль,
  `Hash::make()` / `Hash::check()`; md5/SHA и «шифрование» — вне закона.
- Разобрались, как работают **сессии** (cookie с идентификатором + хранилище,
  в Laravel 11+ — таблица `sessions` в БД) и почему после входа обязателен
  `session()->regenerate()`.
- Узнали механизм **CSRF** и токен `@csrf`, ошибку 419.
- Собрали полный цикл: Form Requests с правилами (включая `confirmed` и
  `Password::defaults()`), `AuthController`, маршруты с middleware
  `guest` / `auth` / `throttle`, layout с `@guest` / `@auth` и флеш-сообщениями.
- Закрепили привычки: выход POST-формой, единое сообщение об ошибке входа,
  лимит попыток, `intended()` для возврата на исходную страницу.

---

## 3.6. Задачи для самостоятельного выполнения

### Задача 1. Страница профиля ★

Вошедшему пользователю нужна личная страница.

1. Создайте `ProfileController` (`php artisan make:controller ProfileController --invokable`).
2. Маршрут `GET /profile` → контроллер, обёрнут в `Route::middleware('auth')`.
3. Шаблон `resources/views/profile.blade.php`: имя, email, дата регистрации
   (`$user->created_at->format('d.m.Y')`).
4. Добавьте в шапку layout ссылку «Профиль» (только внутри `@auth`).

**Проверка себя:** гость, открыв `/profile`, улетает на `/login`; после входа —
возвращается на `/profile` (в этом сценарии видна работа `intended()`).

### Задача 2. «Запомнить меня» ★★

Сейчас сессия живёт до закрытия браузера. Добавим чекбокс «Запомнить меня».

1. В форму входа добавьте чекбокс `<input type="checkbox" name="remember" value="1">`.
2. В `LoginUserRequest::authenticate()` передайте вторым аргументом
   `Auth::attempt(..., $this->boolean('remember'))`.
3. Разберитесь и напишите письменно: что Laravel кладёт в cookie `remember_web_...`,
   зачем в таблице `users` колонка `remember_token` и что происходит, когда
   пользователь вернулся с «умершей» сессией, но живой remember-cookie.

**Проверка себя:** войдя с чекбоксом и закрыв браузер, вы остаётесь авторизованы
после повторного открытия (сессия восстановлена из remember-cookie).

### Задача 3. Подтверждение email ★★★

Колонка `email_verified_at` в `users` уже есть (дефолтная миграция). Сделаем
упрощённое подтверждение без пакетов.

1. В `register()` после создания пользователя отправьте письмо (Mailable —
   `php artisan make:mail VerifyEmailMail`) на `Mail::to($user->email)` с ссылкой:
   `URL::temporarySignedRoute('verification.verify', now()->addDay(), ['user' => $user->id])`.
2. Маршрут `GET /verify/{user}` с middleware `signed` (защита от подделки ссылки):
   записывает `$user->forceFill(['email_verified_at' => now()])->save()` и
   redirect на главную.
3. В шапке для пользователей без подтверждения показывайте плашку «Email не
   подтверждён» со ссылкой «отправить письмо ещё раз».
4. Для проверки писем поставьте в `.env` `MAIL_MAILER=log` — письма будут
   целиком попадать в `storage/logs/laravel.log`.

**Проверка себя:** свежая ссылка из лога подтверждает email; клик по ссылке через
двое суток даёт 403 — подпись истекла, и это правильно.

---

*В следующей главе превратим дерево категорий из сидера в настоящую навигацию:
рекурсивные запросы, меню на всех страницах и выбор категории при создании
объявления.*
