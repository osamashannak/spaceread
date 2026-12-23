package blobstorage

type Config struct {
	StorageAccountName string `env:"AZURE_STORAGE_ACCOUNT"`
	StorageAccessKey   string `env:"AZURE_STORAGE_ACCESS_KEY"`

	MaterialsContainer   string `env:"MATERIALS_CONTAINER"`
	AttachmentsContainer string `env:"ATTACHMENTS_CONTAINER"`
	// PreviewsContainer holds PDF copies that only admins can open.
	PreviewsContainer string `env:"PREVIEWS_CONTAINER, default=previews"`
}
