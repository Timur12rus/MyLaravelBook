# Глава 6. Загрузка и обработка изображений

> **Проект главы:** объявления обретут лица. Добавим в форму поле загрузки
> фотографий (несколько за раз), научимся проверять, что нам прислали именно
> картинки, сохраним каждую в двух размерах — большое фото и миниатюру,
> покажем фото на карточках и в галерее страницы объявления. По пути
> разберёмся, почему загрузка файлов совсем не похожа на приём обычных
> текстовых полей, и напишем первый **сервис-класс**.

---

## 6.1. Введение

Доска объявлений без фотографий — как магазин без витрины. По статистике
крупных площадок, объявления с фото получают в разы больше откликов: покупатель
хочет **видеть** вещь, а не читать про неё.

**Бизнес-задача этой главы:**

- в форме создания и редактирования — поле **загрузки фото**, сразу нескольких;
- сервер проверяет: это действительно картинки, разрешённых форматов, не
  тяжелее 4 МБ, не больше пяти за раз;
- каждое фото автоматически превращается в **миниатюру** — чтобы карточки
  загружались мгновенно;
- фото видны на карточке, в галерее страницы объявления; у объявления без
  фото — аккуратная заглушка «Нет фото»;
- владелец может **удалить** фото по одному;
- и чтобы тестовые объявления не выглядели пусто — сидер научится рисовать
  фото-заглушки сам.

За кадром останется главное открытие главы: файлы живут в **двух мирах
сразу** — сами файлы на диске, сведения о них в базе. С этим разделением
связаны почти все ошибки новичков в работе с загрузками, и мы разберём каждую.

---

## 6.2. Теоретическая база

### 6.2.1. Новые слова главы

| Слово | Что это простыми словами |
|---|---|
| **multipart/form-data** | Способ «упаковки» формы, когда к текстовым полям прилагаются файлы: всё едет одним запросом, но файлы — отдельными «вагонами» |
| **enctype** | Атрибут `<form>`, которым объявляется способ упаковки. Без него файлы просто не доедут |
| **MIME-тип** | «Тип груза»: `image/jpeg`, `application/pdf`. По нему сервер понимает, что ему прислали на самом деле |
| **UploadedFile** | Объект Laravel, в который «завёрнут» каждый загруженный файл |
| **Временная папка** | Где PHP держит загруженные файлы, пока вы не решили их судьбу; не забрали — они удалятся сами |
| **Диск (Storage)** | Абстракция Laravel над «куда складывать файлы»: локальная папка сегодня, облако завтра — код не меняется |
| **Символическая ссылка** | «Ярлык» в одной папке, указывающий на другую. `public/storage` — окно выдачи склада `storage/app/public` |
| **Миниатюра** | Уменьшенная копия фото для списков; большое фото грузится только когда человек захотел рассмотреть |
| **GD** | Библиотека, встроенная в PHP: умеет менять размер изображений, обрезать, перекодировать |
| **EXIF** | Служебные данные внутри фото: модель камеры, дата и — сюрприз — GPS-координаты места съёмки |
| **Сервис-класс** | Обычный класс, в котором живёт «деловая» логика; контроллер становится дирижёром: получил запрос → позвал сервис → перенаправил |

### 6.2.2. Чем загрузка файла отличается от текстового поля

До сих пор все формы присылали только текст. За кулисами браузер упаковывал
поля в одну строку вида `title=Велосипед&price=18500` — как письмо в конверте.
Файл в такой конверт не вложишь: это килобайты и мегабайты двоичных данных.

Поэтому форма с файлами объявляет **другой способ упаковки**:

```html
<!-- Обычная форма: поля едут одной строкой -->
<form method="POST" action="...">

<!-- Форма с файлами: каждый файл — отдельный «вагон» поезда -->
<form method="POST" action="..." enctype="multipart/form-data">
```

Атрибут `enctype="multipart/form-data"` — это и есть приказ «упакуй по-
другому». Забыли его — файлы молча не доедут: PHP их даже не сохранит во
временную папку, а `$request->file()` вернёт пустоту. Это ошибка №1 у
новичков, и вы её обязательно сделаете один раз — теперь будете узнавать
симптомы.

Что происходит после нажатия «Отправить»:

```text
1. PHP принял запрос и разложил файлы во временную папку (/tmp)
2. Laravel завернул каждый файл в объект UploadedFile
3. $request->file('photos') — ваши ручки к этим объектам
4. Ваш код «переезжает» файл на постоянное место: store(), put()...
   Не переехал — PHP удалит временный файл в конце запроса.
```

Отсюда правило: **загруженный файл не существует, пока вы его не сохранили**.
PHP не будет хранить его за вас.

И ещё одна разница с текстом. Текстовое поле врёт — не страшно: валидация
проверит и вернёт на форму. Файл врёт — страшнее: вместо «фото котика» можно
прислать скрипт под именем `kotik.php`. Поэтому файлы проверяют строже:

- **не верьте имени файла** — оно вводится пользователем и может быть каким
  угодно: `kotik.php`, `../../.env`, `photo.php.jpg`;
- **не верьте MIME-типу, заявленному браузером** — он тоже присылается
  клиентом и подделывается за минуту;
- **верьте содержимому** — правило `image` в Laravel заглядывает внутрь файла
  (библиотека finfo читает «магические байты» в начале) и проверяет, что это
  действительно изображение;
- **сохраняйте под случайным именем** — тогда даже хитрое имя от клиента
  ни на что не влияет.

### 6.2.3. Диски Storage и ссылка storage:link

Куда сохранять загруженные файлы? Не в `public/` напрямую и не куда попало.
Laravel предлагает понятие **диска** — именованного «куда», настроенного в
`config/filesystems.php`:

| Диск | Где лежит на самом деле | Кто видит файлы |
|---|---|---|
| `local` | `storage/app` | Только ваш код. Приватный склад: документы, отчёты |
| `public` | `storage/app/public` | Ваш код **и** браузер — но через отдельное «окно выдачи» |
| `s3` | Облачное хранилище Amazon (или совместимое) | Все, у кого есть адрес |

Обратите внимание на `public`: он лежит **не** в общедоступной папке `public/`
проекта, а глубоко внутри `storage/`. Браузер туда не доберётся — Laravel
специально прячет склад от прямого доступа. Чтобы файлы были видны, между
складом и витриной прокладывается **символическая ссылка**:

```bash
php artisan storage:link
```

Команда создаёт «ярлык» `public/storage`, который указывает на
`storage/app/public`. Аналогия: склад за забором и окошко выдачи в заборе.
Файл, положенный на диск `public` по пути `listings/ab12.webp`, доступен
браузеру по адресу `/storage/listings/ab12.webp`.

```text
storage/app/public          ← склад (код кладёт файлы сюда)
        ▲
        ┆ символическая ссылка — «окно выдачи»
        ▼
public/storage              ← видит браузер
        │
        ▼
/storage/listings/ab12.webp ← адрес для тега <img>
```

Зачем такая сложность, если можно было бы просто писать в `public/`? Две
причины. Первая: одинаковый код работает с любым диском — переезд на S3 в
продакшене будет заменой двух строк в `.env`, ни один тег `<img>` не изменится.
Вторая: склад за забором — это контроль. Файлы там не исполняются как
программы (в отличие от файлов, лежащих в `public/` рядом с `index.php`), и
подложенный «скрипт под видом картинки» не сможет запуститься.

### 6.2.4. Миниатюры: зачем и как

Фото с современного телефона — это 3–8 МБ и 4000×3000 пикселей. Что будет,
если поставить такое фото в карточку и «уменьшить» его HTML-атрибутом?

```html
<!-- Так делать нельзя: файл-то остался 8 МБ! -->
<img src="/storage/listings/huge.webp" width="200">
```

Браузер **скачает все 8 МБ** и лишь потом нарисует их в рамке 200 пикселей.
Страница категории с двадцатью такими карточками потянет на 150 МБ — на
мобильном интернете это минута ожидания.

**Миниатюра** — это заранее приготовленная уменьшенная копия: тот же кадр, но
400 пикселей шириной и на 98% легче. В списках показываем миниатюру, большое
фото — по клику, когда человек захотел рассмотреть вещь.

Кто умеет уменьшать картинки? Сам PHP — встроенной библиотекой **GD**
(есть почти в любой сборке; включена ли у вас — проверим в шаге 1). Работать
с ней напрямую — многословно, поэтому возьмём тонкую удобную обёртку — пакет
**Intervention Image**:

```php
$thumb = $manager->read($photo)     // «открыть» загруженный файл
    ->scaleDown(width: 400)         // вписать в 400px, пропорции сохранить
    ->toWebp(quality: 80);          // перекодировать в лёгкий формат webp
```

Пара слов о **webp** — формате от Google: та же картинка весит на 25–35%
меньше, чем JPEG, а понимают его все современные браузеры. Перекодировать всё
загружаемое в webp — бесплатная оптимизация.

И практическая деталь, которая спасает нервы: фото, снятое вертикально,
часто «лежит на боку» — камера пишет в файл горизонтальный кадр, а поворот
записывает отдельным флажком в EXIF. Метод `orientate()` читает этот флажок
и поворачивает кадр как надо.

### 6.2.5. Где живут данные о фото

Остался архитектурный вопрос: как связать фото с объявлением? У одного
объявления фотографий много — значит, колонок `image_path` в таблице
`listings` не хватит, а столбик из `image1, image2, image3...` — это путь в
тупик. Правильное решение уже знакомо по главе 2: **отдельная таблица**.

```text
База: таблица listing_images                Диск: storage/app/public
┌────┬────────────┬────────────────────┬──────────────────────┐    listings/
│ id │ listing_id │ path               │ thumb_path           │      ├── ab12cd.webp    ← большое фото
├────┼────────────┼────────────────────┼──────────────────────┤      └── thumbs/
│ 1  │ 17         │ listings/ab12cd…   │ listings/thumbs/ef…  │          └── ef34gh.webp ← миниатюра
│ 2  │ 17         │ listings/ij56kl…   │ listings/thumbs/mn…  │
└────┴────────────┴────────────────────┴──────────────────────┘
```

Смотрите, как красиво ложатся роли:

- **база хранит адреса** — строки `listing_images` говорят, какие файлы
  принадлежат объявлению и в каком порядке их показывать;
- **диск хранит сами файлы** — база про их содержимое не знает ничего.

А вот и главный подвох главы, запомните его сразу: **это два разных мира, и
удаление в одном не трогает другой**. Удалили строку из базы — файл остался на
диске. Удалили файл — строка в базе указывает на пустоту (битая картинка на
странице). У Foreign Key есть `cascadeOnDelete` — но он удаляет только строки
базы. Диск — не база, у него нет внешних ключей. За оба мира отвечает наш код,
и мы напишем для этого один метод в сервисе.

Заодно новая таблица даёт бесплатный бонус: `sort_order` для порядка показа
(первое фото — главное, оно попадёт на карточку) и простор для будущих полей —
подписи к фото, размера файла.

---

## 6.3. Практика: фото от загрузки до показа

### 6.3.0. Шаг 0. Что строим

| Что | Где | Кому |
|---|---|---|
| Поле загрузки нескольких фото | Форма создания и правки | Автору объявления |
| Проверка файлов (формат, вес, количество) | Form Request | Серверу — спокойствие |
| Сохранение + миниатюры | Новый сервис `ListingImageService` | Серверу и посетителям |
| Галерея на странице объявления | `listings/show` | Всем |
| Фото на карточках, заглушка «Нет фото» | `listings/card` | Всем |
| Удаление фото по одному | Кнопки на странице правки | Владельцу |
| Тестовые фото в сидере | `DatabaseSeeder` | Разработчику |

План по шагам:

1. пакет для работы с изображениями;
2. таблица и модель `ListingImage`;
3. открываем «окно выдачи» — `storage:link`;
4. сервис `ListingImageService` — первый сервис-класс;
5. правила валидации для файлов;
6. формы: поле загрузки и управление фото;
7. контроллер: приём, добавление, удаление фото;
8. показ: карточки, галерея, заглушка;
9. тестовые фото в сидере;
10. проверяем всё руками.

### 6.3.1. Шаг 1. Пакет для работы с изображениями

Ставим Intervention Image:

```bash
composer require intervention/image
```

Пакет установится в версии 3.x — все примеры книги написаны именно под третью
версию.

Теперь проверим, что в вашей сборке PHP есть GD — «руками», которыми мы будем
уменьшать картинки:

```bash
php -m
```

Команда печатает список подключённых расширений. Найдите в нём `gd`.

- **macOS (Herd) и Windows (Laragon):** `gd` там уже включён — ничего делать
  не нужно.
- **XAMPP:** откройте `php/php.ini`, найдите строку `;extension=gd` и уберите
  точку с запятой в начале (точка с запятой — это «строка закомментирована»).
  После правки перезапустите Apache.

### 6.3.2. Шаг 2. Таблица и модель ListingImage

Новая сущность — новые миграция и модель:

```bash
php artisan make:migration create_listing_images_table
php artisan make:model ListingImage
```

**Миграция** (появится в `database/migrations/`):

```php
<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('listing_images', function (Blueprint $table): void {
            $table->id();

            // Владелец фото. При удалении объявления строки-фото умрут
            // вместе с ним. ВНИМАНИЕ: это удаляет строки базы, но НЕ файлы
            // на диске — за них отвечает код (шаг 7).
            $table->foreignId('listing_id')->constrained()->cascadeOnDelete();

            $table->string('path');       // большое фото, путь от склада
            $table->string('thumb_path'); // миниатюра
            $table->unsignedSmallInteger('sort_order')->default(0); // порядок показа

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('listing_images');
    }
};
```

`cascadeOnDelete` — знакомый по главе 2 приём. Объявление удалили — строки его
фото исчезли сами. Ещё раз, потому что это важно: **строки исчезнут, файлы на
диске — нет**. Не пропустите в шаге 7, где мы это чиним.

**`app/Models/ListingImage.php`:**

```php
<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ListingImage extends Model
{
    protected $fillable = [
        'listing_id',
        'path',
        'thumb_path',
        'sort_order',
    ];

    // К какому объявлению относится фото.
    public function listing(): BelongsTo
    {
        return $this->belongsTo(Listing::class);
    }
}
```

Теперь обратная связь. В модели `app/Models/Listing.php` добавьте метод (и
`use`-строку к существующим):

```php
use Illuminate\Database\Eloquent\Relations\HasMany;

// Фотографии объявления, в порядке sort_order.
public function images(): HasMany
{
    return $this->hasMany(ListingImage::class)->orderBy('sort_order');
}
```

Обратите внимание на `->orderBy()` прямо в связи: теперь **любой** код,
который попросит `$listing->images`, получит фото в правильном порядке —
сортировка живёт в одном месте, как и договаривались в главе 2 про связь
`children()`.

Применяем миграцию:

```bash
php artisan migrate
```

### 6.3.3. Шаг 3. Открываем склад: storage:link

```bash
php artisan storage:link
```

Ответ `The [public/storage] directory has been linked.` — «окно выдачи»
открыто. (На Windows команда может попросить права администратора — это
особенность создания ярлыков в системе; запустите терминал от администратора.)

**Проверьте себя.** Склад с окном — это не теория, убедимся вживую:

```bash
php artisan tinker
```

```php
// Кладём на склад пробный файл:
Illuminate\Support\Facades\Storage::disk('public')->put('test.txt', 'привет!');

// Спрашиваем его публичный адрес:
Illuminate\Support\Facades\Storage::disk('public')->url('test.txt');
// → "http://bboard.test/storage/test.txt" (адрес зависит от вашего хоста)
```

Откройте напечатанный адрес в браузере — увидите «привет!». Файл лежит в
`storage/app/public/test.txt`, а читается через `public/storage` — ссылка
работает. Уберите за собой:

```php
Illuminate\Support\Facades\Storage::disk('public')->delete('test.txt');
```

Выйдите из tinker (`exit`).

### 6.3.4. Шаг 4. Сервис ListingImageService

Логика «сохранить фото в двух размерах и прикрепить к объявлению» понадобится
в двух местах: при создании объявления и при добавлении фото через правку.
По правилу DRY ей положен собственный дом — и это удобный момент завести
первый **сервис-класс**.

Сервис-класс — это просто обычный класс без магии. Его смысл — разделение
ответственности (буква S из SOLID): контроллер ведёт разговор с HTTP
(запрос, ответ, редирект), сервис делает «дело» (файлы, миниатюры). Контроллер
тонкий и читается сверху вниз, сервис легко протестировать отдельно.

Создайте папку `app/Services/` и файл `app/Services/ListingImageService.php`:

```php
<?php

namespace App\Services;

use App\Models\Listing;
use App\Models\ListingImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;

class ListingImageService
{
    private ImageManager $images;

    public function __construct()
    {
        // Драйвер GD (шаг 1). Захотите Imagick — поменяете только
        // эту строку, весь остальной код останется прежним.
        $this->images = new ImageManager(new Driver());
    }

    // Сохраняет каждое загруженное фото (большое + миниатюра)
    // и прикрепляет к объявлению.
    public function attach(Listing $listing, ?array $photos): void
    {
        if ($photos === null || $photos === []) {
            return; // поле необязательное: фото может не быть вовсе
        }

        // Новые фото встают в конец очереди уже существующих.
        $sortOrder = $listing->images()->count();

        foreach ($photos as $photo) {
            $sortOrder++;

            $listing->images()->create([
                'path' => $this->storeResized($photo, maxWidth: 1600, folder: 'listings'),
                'thumb_path' => $this->storeResized($photo, maxWidth: 400, folder: 'listings/thumbs'),
                'sort_order' => $sortOrder,
            ]);
        }
    }

    // Удаляет фото в ОБОИХ мирах: файлы с диска и строку из базы.
    public function remove(ListingImage $image): void
    {
        Storage::disk('public')->delete([$image->path, $image->thumb_path]);
        $image->delete();
    }

    // Один приём для большого фото и миниатюры: отличаются только
    // максимальная ширина и папка. Дубль кода победили параметрами.
    private function storeResized(UploadedFile $photo, int $maxWidth, string $folder): string
    {
        $image = $this->images
            ->read($photo)                  // «открыли» загруженный файл
            ->orientate()                   // чиним поворот из EXIF
            ->scaleDown(width: $maxWidth);  // вписать в ширину, пропорции сохранятся

        // Случайное имя: никогда не сохраняем файл под именем от клиента.
        $path = $folder.'/'.uniqid().'.webp';

        Storage::disk('public')->put($path, (string) $image->toWebp(quality: 80));

        return $path;
    }
}
```

Разбор ключевых решений:

- **Два файла на каждое фото.** `storeResized()` вызывается дважды с разными
  параметрами: 1600px — «большое» для страницы, 400px — миниатюра для
  карточек. Оба перекодируются в webp — трафик экономится на обоих.
- **Мы не сохраняем оригинал вообще.** Кадр уменьшается и перекодируется —
  и это не только экономия места. В оригинале с телефона живут EXIF-данные,
  включая GPS-координаты места съёмки. Пересозданное изображение метаданные
  теряет — приватность пользователя защищена бесплатно.
- **`?array $photos` и ранняя проверка.** Поле загрузки необязательное: если
  пользователь не выбрал ни одного файла, `$request->file('photos')` вернёт
  `null`. Сервис честно обрабатывает оба случая и не делает ничего.
- **`remove()` — оба мира в одном методе.** Сначала файлы, потом строка базы.
  Если порядок перепутать, строка ещё будет указывать на уже удалённые файлы.

Как сервис попадёт в контроллер? Магии нет: допишите класс в аргументы метода
— Laravel сам создаст объект и передаст его. Это тот же механизм, что
подставляет Form Request и модели из адреса; называется контейнер
зависимостей. Пока просто запомните приём — увидите его в шаге 7.

### 6.3.5. Шаг 5. Правила валидации для фото

Файлы проверяются там же, где всё остальное, — в Form Request. Откройте
`app/Http/Requests/StoreListingRequest.php` и допишите правила (новое — в
конце списка `rules()`):

```php
<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreListingRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'min:5', 'max:120'],
            'category_id' => ['required', 'integer', 'exists:categories,id'],
            'price' => ['nullable', 'numeric', 'min:0', 'max:99999999'],
            'description' => ['required', 'string', 'min:20', 'max:5000'],

            // ── Фото ────────────────────────────────────────────────
            // Поле необязательное. 'array' — ждём массив файлов,
            // 'max:5' — не больше пяти файлов за раз.
            'photos' => ['nullable', 'array', 'max:5'],

            // Каждое фото проверяется отдельно: photos.0, photos.1...
            // 'image' смотрит СОДЕРЖИМОЕ файла, а не имя (теория 6.2.2):
            // переименованный .php сюда не пройдёт.
            // 'mimes' — белый список форматов.
            // 'max' для файлов считается в КИЛОБАЙТАХ: 4096 КБ = 4 МБ.
            'photos.*' => ['image', 'mimes:jpg,jpeg,png,webp', 'max:4096'],
        ];
    }
}
```

`UpdateListingRequest` трогать не нужно — он наследует правила от
`StoreListingRequest`, и фото-правила приехали сами. Вот оно, достоинство
наследования из главы 5: одна правка — обе формы обновились.

Две тонкости, о которых стоит знать заранее:

- **`max:5` — это за одну отправку формы.** Лимит «не больше пяти фото у
  объявления всего» — задача 1 в конце главы: валидация не знает про базу,
  а проверка «вместе с уже загруженными» делается в контроллере.
- **Сообщения об ошибках файлов будут на английском** («The photos.0 field
  must be an image.») — Laravel по умолчанию не знает русского. Как
  локализовать — в подводных камнях, пункт 9.

### 6.3.6. Шаг 6. Форма: поле загрузки и управление фото

**Шаг 6а. Общее поле в partial.** Откройте
`resources/views/listings/_fields.blade.php` и допишите в конец пятый блок
(первые четыре не меняются):

```blade
{{-- Поля формы объявления: include из create и edit. --}}
{{-- Ожидает переменные: $listing (модель, возможно пустая), $categories (дерево). --}}

<div class="field">
    <label for="title">Что продаёте?</label>
    <input id="title" name="title" type="text"
           value="{{ old('title', $listing->title) }}" required maxlength="120">
    @error('title') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="category_id">Категория</label>
    <select id="category_id" name="category_id" required>
        <option value="" disabled @selected(! old('category_id', $listing->category_id))>
            — выберите категорию —
        </option>
        @foreach ($categories as $root)
            <option value="{{ $root->id }}"
                @selected((string) old('category_id', $listing->category_id) === (string) $root->id)>
                {{ $root->name }}
            </option>
            @foreach ($root->children as $child)
                <option value="{{ $child->id }}"
                    @selected((string) old('category_id', $listing->category_id) === (string) $child->id)>
                    — {{ $child->name }}
                </option>
            @endforeach
        @endforeach
    </select>
    @error('category_id') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="price">Цена, ₽ <span class="muted">(оставьте пустым, если не указана)</span></label>
    <input id="price" name="price" type="number" step="0.01" min="0"
           value="{{ old('price', $listing->price) }}">
    @error('price') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="description">Описание</label>
    <textarea id="description" name="description" rows="8" required
              minlength="20" maxlength="5000">{{ old('description', $listing->description) }}</textarea>
    @error('description') <p class="error">{{ $message }}</p> @enderror
</div>

<div class="field">
    <label for="photos">Фотографии
        <span class="muted">(до 5 штук за раз, JPG/PNG/WebP, не тяжелее 4 МБ каждая)</span>
    </label>
    <input id="photos" name="photos[]" type="file" accept="image/*" multiple>
    @error('photos.*') <p class="error">{{ $message }}</p> @enderror
</div>
```

Три новых приёма:

- **`name="photos[]"`** — квадратные скобки приказывают браузеру упаковать
  все выбранные файлы в один массив. На сервере `$request->file('photos')`
  вернёт массив объектов `UploadedFile`, а не один файл.
- **`multiple`** — разрешает выбрать несколько файлов в диалоге (с Ctrl/Cmd —
  вразброс). `accept="image/*"` — подсказка диалогу выбора: показывать
  сначала картинки. Помните: `accept` — вежливость интерфейса, реальную
  проверку делает валидация.
- **`@error('photos.*')`** — ошибки у файлов приходят с номерами:
  `photos.0`, `photos.1`... Звёздочка-шаблон ловит любую из них и показывает
  первое сообщение.

**Шаг 6б. Форма создания.** Откройте `resources/views/listings/create.blade.php`
и добавьте форме атрибут `enctype` — тот самый из теории 6.2.2:

```blade
@extends('layouts.app')

@section('title', 'Новое объявление')

@section('content')
<div class="auth-box form-box">
    <h1>Новое объявление</h1>
    <p class="muted">Сначала появится в черновиках — опубликуете, когда будете готовы.</p>

    {{-- enctype ОБЯЗАТЕЛЕН: без него файлы молча не доедут. --}}
    <form method="POST" action="{{ route('listings.store') }}" enctype="multipart/form-data">
        @csrf
        @include('listings._fields')
        <button type="submit" class="btn btn-primary">Сохранить черновик</button>
    </form>
</div>
@endsection
```

**Шаг 6в. Форма правки.** Здесь новинок больше: тем же атрибутом, блок
управления уже загруженными фото — и важное правило HTML: **форму нельзя
вкладывать в форму**. Поэтому каждая карточка фото — отдельная маленькая
форма со своей кнопкой «Удалить», а стоят они до основной формы.

Замените `resources/views/listings/edit.blade.php` целиком:

```blade
@extends('layouts.app')

@section('title', 'Редактирование: '.$listing->title)

@section('content')
<div class="auth-box form-box">
    <h1>Редактирование</h1>

    {{-- Управление загруженными фото: отдельные мини-формы,
         потому что form внутри form запрещён. --}}
    @if ($listing->images->isNotEmpty())
        <div class="photo-manager">
            @foreach ($listing->images as $image)
                <div class="photo-item">
                    <img src="{{ Storage::url($image->thumb_path) }}"
                         alt="Фото {{ $loop->iteration }} — {{ $listing->title }}">
                    <form method="POST"
                          action="{{ route('listings.images.destroy', [$listing, $image]) }}"
                          onsubmit="return confirm('Удалить это фото?')">
                        @csrf
                        @method('DELETE')
                        <button type="submit" class="btn btn-danger btn-small">Удалить</button>
                    </form>
                </div>
            @endforeach
        </div>
    @else
        <p class="muted">У объявления пока нет фотографий.</p>
    @endif

    <form method="POST" action="{{ route('listings.update', $listing) }}"
          enctype="multipart/form-data">
        @csrf
        @method('PUT')
        @include('listings._fields')
        <button type="submit" class="btn btn-primary">Сохранить изменения</button>
    </form>
</div>
@endsection
```

Новое здесь:

- **`Storage::url($image->thumb_path)`** — превращает путь со склада в
  публичный адрес `/storage/...`. Фасад `Storage` доступен в шаблонах без
  импортов — Laravel регистрирует его как псевдоним. Путь хранится в колонке,
  адрес вычисляется на месте: смените диск на облачный — шаблоны не заметят.
- **`route('listings.images.destroy', [$listing, $image])`** — маршрут
  с двумя параметрами получит оба значения; объявим его в следующем шаге.
- **`confirm()` перед удалением** — та же вежливость, что у удаления
  объявления в главе 5.

### 6.3.7. Шаг 7. Контроллер: принимаем и удаляем фото

Теперь маршруты и контроллер. В `routes/web.php` добавьте один DELETE-маршрут
внутрь `auth`-группы (файл целиком — для сверки):

```php
<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\HomeController;
use App\Http\Controllers\ListingController;
use Illuminate\Support\Facades\Route;

Route::get('/', [HomeController::class, 'index'])->name('home');

Route::get('/categories/{category:slug}', [CategoryController::class, 'show'])
    ->name('categories.show');

// Публичная страница объявления: видна всем, адрес — по slug (глава 4).
Route::get('/listings/{listing}', [ListingController::class, 'show'])
    ->name('listings.show');

// Гостям — формы и обработчики регистрации и входа.
Route::middleware('guest')->group(function (): void {
    Route::get('/register', [AuthController::class, 'showRegister'])->name('register');
    Route::post('/register', [AuthController::class, 'register'])->name('register.store');

    Route::get('/login', [AuthController::class, 'showLogin'])->name('login');
    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:5,1')
        ->name('login.store');
});

// CRUD объявлений и действия статусов — только для вошедших.
Route::middleware('auth')->group(function (): void {
    // Всё, кроме show: его мы объявили выше, отдельным публичным маршрутом.
    Route::resource('listings', ListingController::class)->except(['show']);

    // Переходы статуса — действия, поэтому POST (как выход из аккаунта).
    Route::post('/listings/{listing}/publish', [ListingController::class, 'publish'])
        ->name('listings.publish');
    Route::post('/listings/{listing}/archive', [ListingController::class, 'archive'])
        ->name('listings.archive');

    // Удаление одного фото: и объявление, и фото — в адресе.
    Route::delete('/listings/{listing}/images/{image}', [ListingController::class, 'destroyImage'])
        ->name('listings.images.destroy');
});

// Выход: только POST и только для вошедших.
Route::post('/logout', [AuthController::class, 'logout'])
    ->middleware('auth')
    ->name('logout');
```

Маршрут читается как фраза: «удали из объявления `{listing}` фото `{image}`».
Адрес вложенный — и это не украшение: из URL сразу видно, чьё это фото, а
Route Model Binding найдёт обе модели до нас.

Теперь контроллер. Меняются пять методов и добавляется один; новые
`use`-строки — вверху. Откройте `app/Http/Controllers/ListingController.php`
и приведите к виду:

```php
<?php

namespace App\Http\Controllers;

use App\Enums\ListingStatus;
use App\Http\Requests\StoreListingRequest;
use App\Http\Requests\UpdateListingRequest;
use App\Models\Category;
use App\Models\Listing;
use App\Models\ListingImage;
use App\Services\ListingImageService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\View\View;

class ListingController extends Controller
{
    // ── «Мои объявления» ────────────────────────────────────

    public function index(): View
    {
        $listings = Listing::query()
            ->where('user_id', Auth::id()) // только мои
            ->with('category')             // категория для таблицы — без N+1
            ->latest('created_at')
            ->get();

        return view('listings.index', ['listings' => $listings]);
    }

    // ── Создание ────────────────────────────────────────────

    public function create(): View
    {
        return view('listings.create', [
            'listing' => new Listing(),
            'categories' => $this->categoryTree(),
        ]);
    }

    public function store(StoreListingRequest $request, ListingImageService $images): RedirectResponse
    {
        $data = $request->validated();

        $data['user_id'] = Auth::id();          // автор — вошедший
        $data['slug'] = $this->makeUniqueSlug($data['title']);
        $data['status'] = ListingStatus::Draft; // новое — всегда черновик

        $listing = Listing::create($data);

        // Фото прикрепляем ПОСЛЕ создания: без номера объявления
        // строкам-фото некуда ссылаться. Laravel сам создал $images —
        // контейнер зависимостей в действии (шаг 4).
        $images->attach($listing, $request->file('photos'));

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Черновик создан. Опубликуйте его, когда будете готовы.');
    }

    // ── Просмотр ────────────────────────────────────────────

    public function show(Listing $listing): View
    {
        $isOwner = $listing->user_id === Auth::id();

        // Чужое объявление показываем только в активном статусе.
        if (! $isOwner && $listing->status !== ListingStatus::Active) {
            abort(404);
        }

        // Загружаем всё, что покажет шаблон: категорию, автора и фото.
        // Заодно починка из главы 5: раньше категория и автор
        // подгружались «лениво» — страховка N+1 такое не одобряет.
        $listing->load(['category', 'user:id,name', 'images']);

        return view('listings.show', [
            'listing' => $listing,
            'isOwner' => $isOwner,
        ]);
    }

    // ── Редактирование ──────────────────────────────────────

    public function edit(Listing $listing): View
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        // Шаблон edit показывает фото — загрузим их явно:
        // тихая ленивая загрузка (глава 2) здесь не пройдёт.
        $listing->load('images');

        return view('listings.edit', [
            'listing' => $listing,
            'categories' => $this->categoryTree(),
        ]);
    }

    public function update(Listing $listing, UpdateListingRequest $request, ListingImageService $images): RedirectResponse
    {
        $listing->update($request->validated());

        // Если в форме правки выбрали новые фото — встанут в конец
        // очереди к старым. Тот же сервис, тот же метод: DRY.
        $images->attach($listing, $request->file('photos'));

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Изменения сохранены.');
    }

    // ── Удаление ────────────────────────────────────────────

    public function destroy(Listing $listing, ListingImageService $images): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        // cascadeOnDelete почистит СТРОКИ базы, но не файлы на диске —
        // два мира, помните? Чистим руками, каждый файл.
        foreach ($listing->images()->get() as $image) {
            $images->remove($image);
        }

        $listing->delete();

        return redirect()
            ->route('listings.index')
            ->with('success', 'Объявление удалено.');
    }

    // ── Удаление одного фото ────────────────────────────────

    public function destroyImage(Listing $listing, ListingImage $image, ListingImageService $images): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        // Фото обязано принадлежать объявлению из адреса: кто-то мог
        // склеить URL из чужого объявления и чужого фото. Не совпало — 404.
        if ($image->listing_id !== $listing->id) {
            abort(404);
        }

        $images->remove($image);

        return back()->with('success', 'Фото удалено.');
    }

    // ── Переходы статуса ────────────────────────────────────

    public function publish(Listing $listing): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        if ($listing->status !== ListingStatus::Draft) {
            return back()->with('error', 'Опубликовать можно только черновик.');
        }

        $listing->update([
            'status' => ListingStatus::Active,
            'published_at' => now(),
        ]);

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Объявление опубликовано!');
    }

    public function archive(Listing $listing): RedirectResponse
    {
        if ($listing->user_id !== Auth::id()) {
            abort(403);
        }

        if ($listing->status !== ListingStatus::Active) {
            return back()->with('error', 'В архив можно отправить только активное объявление.');
        }

        $listing->update(['status' => ListingStatus::Archived]);

        return redirect()
            ->route('listings.show', $listing)
            ->with('success', 'Объявление перемещено в архив.');
    }

    // ── Служебные методы ────────────────────────────────────

    // Дерево категорий для выпадающего списка (глава 4).
    private function categoryTree(): iterable
    {
        return Category::query()
            ->whereNull('parent_id')
            ->with('children')
            ->orderBy('sort_order')
            ->get();
    }

    // Slug из заголовка + гарантия уникальности (глава 5).
    private function makeUniqueSlug(string $title): string
    {
        $base = Str::slug($title);
        $slug = $base;
        $attempt = 1;

        while (Listing::query()->where('slug', $slug)->exists()) {
            $attempt++;
            $slug = $base.'-'.$attempt;
        }

        return $slug;
    }
}
```

Разбор новых мест:

- **Сервис в аргументах.** `store()`, `update()`, `destroy()` и
  `destroyImage()` получили второй «гость»-класс — Laravel создаёт его сам.
  Контроллер не знает, как уменьшаются картинки: он просит сервис, сервис
  делает. Так буква S из SOLID выглядит в коде.
- **`$images->attach(...)` после `Listing::create(...)`.** Порядок обязателен:
  фото прикрепляется к объявлению, которого ещё нет? Ни строки в базе, ни
  внешнего ключа. Сначала объявление — потом фото.
- **`destroyImage()` проверяет два условия.** Владелец (403) — как обычно.
  Но и принадлежность фото объявлению (404): адрес со склеенным чужим `id`
  не должен позволить удалить фото чужого объявления, даже случайно.
- **`$listing->images()->get()` в `destroy()`.** Скобки после имени связи —
  это запрос-builder: «выполни сейчас». Без скобок и без `load()` была бы
  ленивая загрузка, которую наша страховка из главы 2 не пропустит.
- **Починка в `show()`.** В главе 5 шаблон показа доставал категорию и автора
  «лениво» — если вы внимательно следили, страховка N+1 уже поднимала руку.
  Явный `load()` всё расставил по местам.

**Проверьте себя.** Пройдите цикл с фото:

1. Создайте объявление и выберите **два** файла в поле «Фотографии».
   Откройте `storage/app/public/listings/` — там четыре новых `.webp`:
   два больших и две миниатюры в `thumbs/`. Исходные JPEG-и не сохранились —
   и правильно.
2. В tinker: `App\Models\Listing::latest('id')->first()->images;` — две
   строки с `sort_order` 1 и 2.
3. Попробуйте отправить «фото» с расширением `.php` (создайте пустой файл с
   таким именем) — валидация вернёт на форму с ошибкой. Содержимое победило
   имя.
4. Выберите шесть файлов за раз — ошибка «не более 5».

### 6.3.8. Шаг 8. Показываем фото: карточки и галерея

**Шаг 8а. Карточка.** Откройте `resources/views/listings/card.blade.php`
и добавьте фото в начало — общий partial обновится сразу на главной и на
страницах категорий:

```blade
{{-- Общая карточка объявления: главная страница и страницы категорий. --}}
<article class="card">
    @if ($listing->images->isNotEmpty())
        <img class="card-img"
             src="{{ Storage::url($listing->images->first()->thumb_path) }}"
             alt="{{ $listing->title }}">
    @else
        <div class="card-img card-img-empty">Нет фото</div>
    @endif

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
```

Первое фото связи — главное: связь `images()` отсортирована по `sort_order`,
`first()` вернёт именно его. Обратите внимание: в `<img>` идёт **миниатюра**,
не большое фото — это и была цель всей теории 6.2.4.

**Шаг 8б. Жадная загрузка фото везде, где есть карточки.** Карточка обращается
к `$listing->images` — страховка N+1 требует загрузить связь заранее.

В `app/Http/Controllers/HomeController.php`:

```php
$listings = Listing::query()
    ->published()
    ->with(['category', 'user:id,name', 'images']) // + images
    ->latest('published_at')
    ->limit(8)
    ->get();
```

В `app/Http/Controllers/CategoryController.php`, метод `show()`:

```php
$listings = Listing::query()
    ->published()
    ->whereIn('category_id', $categoryIds)
    ->with(['category', 'user:id,name', 'images']) // + images
    ->latest('published_at')
    ->get();
```

`ListingController` уже готов — мы добавили `images` в `show()` в шаге 7.

**Шаг 8в. Галерея на странице объявления.** В
`resources/views/listings/show.blade.php` добавьте галерею после панели
владельца (перед описанием):

```blade
@extends('layouts.app')

@section('title', $listing->title)

@section('content')
<article class="listing-page">
    <div class="listing-head">
        <div>
            <h1>{{ $listing->title }}</h1>
            <p class="muted">
                <a href="{{ route('categories.show', $listing->category) }}">
                    {{ $listing->category->name }}
                </a>
                · {{ $listing->user->name }}
                · {{ $listing->created_at->format('d.m.Y') }}
            </p>
        </div>
        <p class="listing-price">
            @if ($listing->price !== null)
                {{ number_format((float) $listing->price, thousands_separator: ' ') }} ₽
            @else
                <em>Цена не указана</em>
            @endif
        </p>
    </div>

    @if ($isOwner)
        {{-- ...панель владельца из главы 5 — без изменений... --}}
        <div class="owner-panel">
            <span class="badge badge-{{ $listing->status->value }}">
                {{ $listing->status->label() }}
            </span>

            @if ($listing->status === \App\Enums\ListingStatus::Draft)
                <form method="POST" action="{{ route('listings.publish', $listing) }}">
                    @csrf
                    <button type="submit" class="btn btn-primary">Опубликовать</button>
                </form>
            @endif

            @if ($listing->status === \App\Enums\ListingStatus::Active)
                <form method="POST" action="{{ route('listings.archive', $listing) }}">
                    @csrf
                    <button type="submit" class="btn">В архив</button>
                </form>
            @endif

            <a href="{{ route('listings.edit', $listing) }}" class="btn">Редактировать</a>

            <form method="POST" action="{{ route('listings.destroy', $listing) }}"
                  onsubmit="return confirm('Удалить объявление безвозвратно?')">
                @csrf
                @method('DELETE')
                <button type="submit" class="btn btn-danger">Удалить</button>
            </form>
        </div>
    @endif

    {{-- Галерея: миниатюры в сетке, клик открывает большое фото. --}}
    <div class="gallery">
        @forelse ($listing->images as $image)
            <a href="{{ Storage::url($image->path) }}" target="_blank">
                <img src="{{ Storage::url($image->thumb_path) }}"
                     alt="Фото {{ $loop->iteration }} — {{ $listing->title }}">
            </a>
        @empty
            <p class="muted">Фотографий у объявления пока нет.</p>
        @endforelse
    </div>

    <div class="listing-description">
        {{ $listing->description }}
    </div>
</article>
@endsection
```

Ссылка ведёт на **большое** фото (`$image->path`), картинка внутри —
**миниатюра** (`$image->thumb_path`). `target="_blank"` открывает большое фото
в новой вкладке: без единой строчки JavaScript у нас честная галерея.

**Шаг 8г. Стили.** Добавьте в CSS-файл:

```css
/* Фото в карточках и галерее */
.card-img {
    width: 100%;
    height: 180px;
    object-fit: cover; /* кадр заполняет рамку, не растягиваясь */
    border-radius: 8px;
    margin-bottom: 10px;
}
.card-img-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    background: #f1f5f9;
    color: #94a3b8;
    font-size: 14px;
    margin-bottom: 10px;
}

.gallery {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 16px;
}
.gallery img {
    width: 150px;
    height: 110px;
    object-fit: cover;
    border-radius: 8px;
    border: 1px solid #e2e8f0;
}
.gallery a:hover img { border-color: #3b82f6; }

/* Управление фото на странице правки */
.photo-manager {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin: 16px 0;
}
.photo-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.photo-item img {
    width: 120px;
    height: 90px;
    object-fit: cover;
    border-radius: 8px;
}

.btn-small {
    padding: 4px 10px;
    font-size: 13px;
}
```

**Проверьте себя.**

1. Карточки объявлений с фото показывают миниатюры; у объявлений без фото —
   серая плашка «Нет фото». Никаких сломанных картинок.
2. Откройте панель разработчика браузера (вкладка Network), обновите
   главную — фотографии весят десятки килобайт, а не мегабайты.
3. Эксперимент: уберите `'images'` из `with(...)` в `HomeController` и
   обновите главную. Страховка N+1 укажет на ленивую загрузку — верните
   `images` на место. Причину исправили, а не выключили проверку.

### 6.3.9. Шаг 9. Тестовые фото в сидере

Тестовые объявления у нас безликие — а с карточками-заглушками и вовсе серые.
Научим сидер рисовать фото сам: цветные прямоугольники вместо настоящих
снимков, зато видно весь механизм — файлы, миниатюры, показ, удаление.

Откройте `database/seeders/DatabaseSeeder.php`, добавьте три `use`-строки к
существующим:

```php
use Illuminate\Support\Facades\Storage;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;
```

И в конец метода `run()` — сразу после создания объявлений — блок:

```php
// ── Тестовые фото ────────────────────────────────────────
// Фото прошлого запуска сидера не нужны — чистим папку,
// иначе на диске накопятся файлы, которых не знает база.
Storage::disk('public')->deleteDirectory('listings');

$manager = new ImageManager(new Driver());
$colors = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed'];

foreach (Listing::all() as $listing) {
    $color = $colors[array_rand($colors)];

    // Большое фото: 800×600, случайный цвет из палитры.
    $path = 'listings/'.uniqid().'.webp';
    Storage::disk('public')->put(
        $path,
        (string) $manager->create(800, 600)->fill($color)->toWebp(80),
    );

    // Миниатюра: 400×300.
    $thumbPath = 'listings/thumbs/'.uniqid().'.webp';
    Storage::disk('public')->put(
        $thumbPath,
        (string) $manager->create(400, 300)->fill($color)->toWebp(80),
    );

    $listing->images()->create([
        'path' => $path,
        'thumb_path' => $thumbPath,
        'sort_order' => 1,
    ]);
}
```

Обратите внимание на первую строку блока: `deleteDirectory()` перед
созданием. Сидер и так стирает базу (`migrate:fresh`), но **диск база не
стирает** — без этой строки каждая пересборка оставляла бы на складе гору
файлов-сирот. Вы уже встречались с этим принципом в шаге 7 — вот он снова.

Запускаем:

```bash
php artisan migrate:fresh --seed
```

Главная страница ожила: каждая карточка с цветным «фото». Это не настоящие
снимки — но вся цепочка «диск → база → миниатюра → карточка» работает по-
настоящему.

### 6.3.10. Шаг 10. Проверяем всё руками

Полный маршрут фотографии — от выбора в диалоге до удаления:

1. **Загрузка.** Создайте объявление с тремя фото. Проверьте
   `storage/app/public/listings/`: шесть webp-файлов (три больших, три
   миниатюры), имена — случайная абракадабра, ни одного оригинального имени.
2. **Валидация.** Попробуйте прислать PDF, переименованный в `.jpg`.
   Правило `image` заглянет внутрь и отвергнет подделку.
3. **Показ.** Опубликуйте объявление: на странице — галерея миниатюр, клик
   открывает большое фото в новой вкладке. На карточке главной — миниатюра
   первого фото.
4. **Добавление при правке.** Войдите в редактирование, выберите ещё одно
   фото, сохраните — новое фото встало **после** существующих (`sort_order`
   продолжил счёт), а не в начало.
5. **Удаление фото.** Удалите среднее фото — остальные остались, в базе на
   одну строку меньше, на диске на два файла меньше.
6. **Права.** Второй пользователь открывает чужое объявление — панели
   владельца и галереи управления нет. Попытка склеить URL чужого
   объявления с чужим фото (`/listings/{чужое}/images/{фото-другого}`) —
   **404**: проверка принадлежности сработала.
7. **Удаление объявления.** Удалите объявление целиком и загляните в
   `storage/app/public/listings/` — его файлов там нет: оба мира чистятся
   вместе.

**Чек-лист главы:**

- [ ] `php artisan migrate` создал таблицу `listing_images`
- [ ] `php artisan storage:link` выполнен, пробный файл открывался в браузере
- [ ] Загруженные фото конвертируются в webp: в папке `listings/` только
      `.webp`, оригинальных имён нет
- [ ] `photos.php` под видом картинки отклонён валидацией
- [ ] Шесть файлов за раз — ошибка «не более 5»
- [ ] Карточки показывают миниатюры, у пустых — заглушка «Нет фото»
- [ ] Клик по миниатюре открывает большое фото; вес фото в Network —
      килобайты
- [ ] Новые фото при правке встают в конец очереди
- [ ] Удаление фото чистит базу и диск; удаление объявления — тоже
- [ ] `migrate:fresh --seed` рисует тестовые фото и не копит мусор

---

## 6.4. Подводные камни и Best Practices

1. **Забытый `enctype="multipart/form-data"`.** Симптом: форма отправляется,
   ошибок нет, а `$request->file('photos')` — `null`. Файлы даже не дошли до
   PHP. Проверка в одну секунду: откройте исходный код страницы и убедитесь,
   что у `<form>` есть атрибут enctype.

2. **Лимиты PHP — выше лимитов валидации.** Наше правило `max:4096` отсекает
   файлы больше 4 МБ, но у самого PHP есть `upload_max_filesize` (по умолчанию
   2M!) и `post_max_size` (8M). Файл больше первого просто не доедет, а общий
   вес формы больше второго уронит запрос с исключением
   `PostTooLargeException` — до нашей валидации он не доживёт. Проверьте свои
   лимиты (`php -i | grep upload_max` или phpinfo) и поднимите при
   необходимости в `php.ini`; в Herd и Laragon — в настройках. Правило:
   настройки PHP всегда щедрее правил валидации, чтобы валидация успевала
   вежливо ответить.

3. **Имя файла и заявленный MIME — не доказательства.** И `kotik.jpg`, и
   заголовок `Content-Type: image/jpeg` присылает клиент — подделываются
   бесплатно. Доказательство только одно: содержимое. Поэтому в правилах —
   `image` (читает «магические байты» файла) и `mimes`, а сохраняем мы под
   случайным именем, оригинальное имя выбрасывается.

4. **Двойные расширения.** Классика атак: файл `photo.php.jpg`. На серверах с
   небрежной настройкой он исполняется как PHP. Наша защита в три слоя:
   валидация содержимого, случайное имя с расширением `.webp`, и хранение на
   складе `storage/`, который не исполняет код (в отличие от папки `public/`,
   где лежит `index.php`). Когда будете деплоить (глава 10), убедитесь, что
   сервер отдаёт файлы склада как статику.

5. **Загруженные файлы не должны попадать в git.** Файлы пользователей — не
   часть кода. Добавьте в корневой `.gitignore` строку:

   ```text
   storage/app/public/listings
   ```

   (Сама ссылка `public/storage` уже в списке исключений по умолчанию.)

6. **Два мира — два удаления.** Самая дорогая ошибка главы: удалить строку
   базы и забыть файл, или наоборот. Итог одинаков — мусор, который растёт
   годами: битые картинки у пользователей, потерянные гигабайты на диске.
   У нас одно место правды — метод `remove()` сервиса; любой код, удаляющий
   фото, обязан идти через него. Объявление удаляется — только после чистки
   его фото.

7. **`width="200"` — не миниатюра.** HTML умеет рисовать маленьким, но
   скачивает всегда целиком. Двадцать карточек по 8 МБ — 160 МБ на страницу.
   Миниатюра — отдельный маленький файл на диске, приготовленный заранее.
   (И не забудьте `object-fit: cover` в CSS, чтобы кадр не растягивался.)

8. **EXIF — вопрос приватности.** Фото с телефона несёт дату, модель камеры и
   GPS-координаты места съёмки. Пользователь, продающий велосипед «у подъезда»,
   вряд ли хочет публиковать координаты своего подъезда. Мы не сохраняем
   оригинал вообще — пересозданное изображение метаданные теряет. Ещё один
   аргумент за обработку при загрузке вместо «сохраним как есть».

9. **Сообщения об ошибках файлов — на английском.** «The photos.0 field must
   be an image.» — понятно не каждому. Русификация: команда
   `php artisan lang:publish` вынесет переводы в папку `lang/`, где их можно
   переписать (или взять готовый русский набор с пакета `laravel-lang`), а в
   `.env` — `APP_LOCALE=ru`. Обратите внимание и на номера в ключах
   (`photos.0`) — это нормально для массивов файлов.

10. **Повторение — сигнал вынести.** Сервис появился не из любви к красоте:
    одна и та же логика понадобилась в `store()` и `update()`. Правило то же,
    что с partial в главе 4 и Policy (анонс в главе 5): два повторения — повод
    завести собственный класс. Не создавайте класс на всякий случай — создайте,
    когда код попросил второй раз.

---

## 6.5. Резюме главы

- Поняли, чем файлы отличаются от текста: **enctype** объявляет упаковку
  multipart/form-data, PHP кладёт файлы во временную папку, Laravel
  оборачивает их в **UploadedFile** — и файл не существует, пока вы его не
  сохранили.
- Доверяем только содержимому: правило `image` проверяет файл изнутри, имя от
  клиента выбрасывается, сохранение — под случайным именем.
- Освоили **диски Storage**: склад `storage/app/public`, «окно выдачи»
  `php artisan storage:link`, адреса `/storage/...` через `Storage::url()`.
  Смена диска (например, на облако) не изменит ни строчки кода.
- Ввели **миниатюры** через Intervention Image: `read() → orientate() →
  scaleDown() → toWebp()`. Карточки грузят лёгкие копии, большое фото — по
  клику. Заодно стираем EXIF — включая GPS-координаты.
- Спроектировали хранение как в главе 2 учили: **отдельная таблица**
  `listing_images` с `listing_id`, путями и `sort_order`; связь `images()`
  с сортировкой прямо внутри.
- Написали первый **сервис-класс** `ListingImageService`: `attach()` и
  `remove()` — единственные места, где код трогает фото. Контроллер сдаётся
  сервису через контейнер зависимостей — просто дописали класс в аргументы.
- Усвоили главное правило главы: **база и диск — два мира**. `cascadeOnDelete`
  чистит строки, файлы чистит только наш код — и он должен чистить.

---

## 6.6. Задачи для самостоятельного выполнения

### Задача 1. Честный лимит «пять фото на объявление» ★

Сейчас `max:5` ограничивает **одну отправку формы**. Пользователь правки
загрузит пять фото, потом ещё пять — и у объявления станет десять. На досках
лимит общий.

1. На странице правки покажите счётчик: «Фото: 3 из 5». Подсказка:
   `{{ $listing->images->count() }}` в шаблоне `edit`.
2. В `store()` и `update()` перед вызовом `attach()` посчитайте будущее
   количество и не позвольте перебор:

   ```php
   $uploaded = count($request->file('photos') ?? []);
   if ($listing->images()->count() + $uploaded > 5) {
       return back()
           ->withErrors(['photos' => 'У объявления не может быть больше пяти фотографий.'])
           ->withInput();
   }
   ```

3. (Для store `$listing->images()->count()` всегда ноль — подумайте: стоит
   ли проверка там вовсе? Ответ объясните себе словами.)

**Проверьте себя:** загрузка шестого фото через правку возвращает на форму с
вразумительным сообщением, введённые поля не стёрлись (`withInput()`).

### Задача 2. Порядок фото: кнопки «раньше» и «позже» ★★

Первое фото — главное (оно на карточке). Дадим владельцу менять порядок.

1. Новый POST-маршрут внутри `auth`-группы:

   ```php
   Route::post('/listings/{listing}/images/{image}/move', [ListingController::class, 'moveImage'])
       ->name('listings.images.move');
   ```

2. В `photo-manager` на странице правки — две мини-формы с кнопками
   «←» и «→» и скрытым полем `<input type="hidden" name="direction" value="up">`
   (для второй кнопки — `down`). Форма внутри формы нельзя — как в шаге 6,
   отдельные формы рядом с «Удалить».
3. Метод `moveImage()`: проверки владельца и принадлежности — как в
   `destroyImage()`. Дальше найдите соседа:

   ```php
   $direction = $request->input('direction') === 'up' ? -1 : 1;

   $neighbor = $listing->images()
       ->where('sort_order', $image->sort_order + $direction)
       ->first();

   if ($neighbor === null) {
       return back(); // крайнее фото двигать некуда
   }
   ```

4. Поменяйте местами `sort_order` двух фото и сохраните. Сначала можно двумя
   `update()`, но подумайте: пока выполнен первый, а второй ещё нет — в базе
   две фотографии с одинаковым порядком. Аккуратнее обернуть обмен в
   `DB::transaction(function (): void { ... })` — «всё или ничего». Вернёмся
   к транзакциям подробнее в главе про оптимизацию.

**Проверьте себя:** после «←» у второго фото он стал первым — и на карточке
объявления теперь именно оно. Напоминание: связь `images()` сортирует сама,
никаких правок показа не нужно.

### Задача 3. Команда `images:prune`: охота на файлы-сироты ★★★

Мы дважды встретили одну и ту же опасность: строки базы и файлы диска могут
разойтись. Напишем инструмент, который находит файлы, о которых база не знает.

1. `php artisan make:command PruneOrphanImages` — своя консольная команда
   (та же порода, что `migrate` и `storage:link`, только ваша).
2. В созданном классе заполните `$signature = 'images:prune'` и
   `$description` — они видны в `php artisan list`.
3. Логика в `handle()`:

   ```php
   $disk = Storage::disk('public');

   // Все файлы на складе:
   $files = $disk->allFiles('listings');

   // Все пути, о которых знает база:
   $known = ListingImage::query()
       ->get(['path', 'thumb_path'])
       ->flatMap(fn ($image) => [$image->path, $image->thumb_path])
       ->all();

   $orphans = array_diff($files, $known);

   foreach ($orphans as $orphan) {
       $disk->delete($orphan);
   }

   $this->info('Удалено файлов-сирот: '.count($orphans));

   return self::SUCCESS;
   ```

4. Проверьте: руками положите в `storage/app/public/listings/` файл
   `fake.webp`, запустите `php artisan images:prune` — файл должен исчезнуть,
   живые фото — остаться.
5. Бонус-мысль для ответа вслух: почему эту команду не стоит запускать по
   расписанию на живом сайте без оговорок? (Подсказка: что произойдёт, если
   пользователь только что выбрал фото, но ещё не нажал «Сохранить»? Где в
   этот момент лежит его файл? Придумайте, как отличить «настоящего сироту».)

---

*В следующей главе BBoard станет настоящей витриной: каталог со всеми
объявлениями, страницы с пагинацией, поиск по названию и фильтры по цене и
категории. Сорок тестовых объявлений наконец встретят свой каталог — и вы
научитесь делать страницы, которые не падают, когда данных становится тысяча.*